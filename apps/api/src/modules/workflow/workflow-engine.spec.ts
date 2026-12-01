import { evaluateConditionExpression, validateConditionExpression } from './workflow-expression';
import { validateWorkflowGraph } from './workflow-validator';

describe('Workflow expression evaluator & security', () => {
  it('evaluates valid declarative string and structured expressions', () => {
    const ctx = { amount: 2500, priority: 'HIGH', approved: true, dept: 'COMPRAS-TI' };
    expect(evaluateConditionExpression("amount >= 2000 && priority in ['HIGH', 'CRITICAL']", ctx)).toBe(true);
    expect(evaluateConditionExpression('approved == true && !(amount < 1000)', ctx)).toBe(true);
    expect(evaluateConditionExpression("dept contains 'TI'", ctx)).toBe(true);
    expect(evaluateConditionExpression('amount > 5000', ctx)).toBe(false);

    expect(
      evaluateConditionExpression(
        {
          all: [
            { field: 'approved', op: 'eq', value: true },
            { any: [{ field: 'amount', op: 'gte', value: 2500 }, { field: 'priority', op: 'eq', value: 'CRITICAL' }] },
          ],
        },
        ctx,
      ),
    ).toBe(true);
  });

  it('rejects malicious or arbitrary code expressions', () => {
    const malicious = [
      'process.exit(1)',
      "require('fs').readFileSync('/etc/passwd')",
      'eval("1+1")',
      'new Function("return true")()',
      '(() => true)()',
      'a == 1; process.exit()',
      '__proto__.polluted == true',
      'constructor.name == "Object"',
      'foo()',
    ];
    for (const expr of malicious) {
      const check = validateConditionExpression(expr);
      expect(check.valid).toBe(false);
      expect(() => evaluateConditionExpression(expr, { a: 1 })).toThrow();
    }
  });
});

describe('Workflow graph validator', () => {
  it('validates a complete workflow including rework loops reaching END', () => {
    const res = validateWorkflowGraph(
      [
        { nodeKey: 'start', nodeType: 'START', label: 'Start' },
        { nodeKey: 'prep', nodeType: 'USER_TASK', label: 'Preparar', configJson: { assigneeType: 'INITIATOR' } },
        { nodeKey: 'aprov', nodeType: 'APPROVAL', label: 'Aprovar', configJson: { assigneeRoleCode: 'org_admin' } },
        { nodeKey: 'gw', nodeType: 'EXCLUSIVE_GATEWAY', label: 'Decisão' },
        { nodeKey: 'svc', nodeType: 'SERVICE_TASK', label: 'Aplicar', configJson: { actionKey: 'purchasing.approve_order' } },
        { nodeKey: 'end', nodeType: 'END', label: 'End' },
      ],
      [
        { edgeKey: 'e1', fromNodeKey: 'start', toNodeKey: 'prep' },
        { edgeKey: 'e2', fromNodeKey: 'prep', toNodeKey: 'aprov' },
        { edgeKey: 'e3', fromNodeKey: 'aprov', toNodeKey: 'gw' },
        { edgeKey: 'e4', fromNodeKey: 'gw', toNodeKey: 'svc', conditionExpr: 'approved == true' },
        { edgeKey: 'e5', fromNodeKey: 'gw', toNodeKey: 'prep', isDefault: true },
        { edgeKey: 'e6', fromNodeKey: 'svc', toNodeKey: 'end' },
      ],
    );
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it('detects missing END, orphan nodes, missing assignees, invalid service actions, and impossible-to-finish loops', () => {
    const res = validateWorkflowGraph(
      [
        { nodeKey: 'start', nodeType: 'START', label: 'Start' },
        { nodeKey: 'task1', nodeType: 'USER_TASK', label: 'Task 1', configJson: {} },
        { nodeKey: 'svc1', nodeType: 'SERVICE_TASK', label: 'BadSvc', configJson: { actionKey: 'hack.sql' } },
        { nodeKey: 'orphan', nodeType: 'NOTIFICATION', label: 'Orphan', configJson: { recipientType: 'INITIATOR' } },
        { nodeKey: 'end', nodeType: 'END', label: 'End' },
      ],
      [
        { edgeKey: 'e1', fromNodeKey: 'start', toNodeKey: 'task1' },
        { edgeKey: 'e2', fromNodeKey: 'task1', toNodeKey: 'svc1' },
        { edgeKey: 'e3', fromNodeKey: 'svc1', toNodeKey: 'task1' },
      ],
    );
    expect(res.valid).toBe(false);
    const codes = new Set(res.errors.map((e) => e.code));
    expect(codes.has('MISSING_TASK_ASSIGNEE')).toBe(true);
    expect(codes.has('INVALID_SERVICE_ACTION')).toBe(true);
    expect(codes.has('UNREACHABLE_NODE')).toBe(true);
    expect(codes.has('CANNOT_REACH_END')).toBe(true);
    expect(codes.has('END_WITHOUT_INCOMING')).toBe(true);
  });
});
