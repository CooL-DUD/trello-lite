// Thin fetch wrapper: JSON in/out, cookie auth, unified error object.

const MESSAGES = {
  INVALID_CREDENTIALS: 'Неверный email или пароль',
  EMAIL_TAKEN: 'Этот email уже зарегистрирован',
  USER_NOT_FOUND: 'Пользователь с таким email не зарегистрирован',
  ALREADY_MEMBER: 'Пользователь уже участник проекта',
  INVITATION_EXISTS: 'Этому пользователю уже отправлено приглашение',
  VERSION_CONFLICT: 'Задачу только что изменил другой участник. Данные обновлены — повторите действие.',
  PROJECT_ARCHIVED: 'Проект в архиве — изменения недоступны',
  COLUMN_NOT_EMPTY: 'Сначала перенесите или удалите задачи из колонки',
  LAST_COLUMN: 'На доске должна остаться хотя бы одна колонка',
  FORBIDDEN: 'Недостаточно прав для этого действия',
  NOT_FOUND: 'Не найдено',
  VALIDATION_ERROR: 'Проверьте правильность заполнения полей',
  WRONG_PASSWORD: 'Текущий пароль указан неверно',
  TOO_MANY_REQUESTS: 'Слишком много попыток, попробуйте позже',
  NETWORK: 'Нет связи с сервером',
};

export class ApiError extends Error {
  constructor(status, body) {
    const code = body?.error?.code || (status === 0 ? 'NETWORK' : 'UNKNOWN');
    super(MESSAGES[code] || body?.error?.message || `Ошибка ${status}`);
    this.status = status;
    this.code = code;
    this.details = body?.error?.details || [];
    this.current = body?.error?.current;
  }
}

let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, null);
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized?.();
    throw new ApiError(res.status, data);
  }
  return data;
}
