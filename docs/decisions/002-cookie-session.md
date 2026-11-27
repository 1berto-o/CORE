# ADR 002 — Sessão via cookies HttpOnly

## Status

Aceito

## Contexto

Armazenar JWT em `localStorage` expõe tokens a XSS.

## Decisão

Access/refresh em cookies HttpOnly + CSRF token em cookie legível e header.

## Consequências

Requer CORS com credentials e cuidado com SameSite; melhor postura contra XSS de token.
