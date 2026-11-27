import { ApiError } from './api';

export function queryErrorMessage(error: unknown, fallback = 'Não foi possível carregar os dados.'): string {
  if (error instanceof ApiError) {
    if (error.status === 404) {
      return 'Este módulo ainda não está disponível no servidor (endpoint não encontrado).';
    }
    return error.message || fallback;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}

export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}