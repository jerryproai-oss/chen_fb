import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import type { Session, User } from '@prisma/client';
import { COOKIE_NAME, validateSession } from '@/lib/auth/session';
import {
  TERMINAL_COOKIE_NAME,
  validateTerminal,
  type VerifiedTerminal,
} from '@/lib/auth/terminal';

// ── 型別定義 ─────────────────────────────────────────────────

/** 已驗證的請求上下文，包含使用者與 session 資訊 */
export type AuthenticatedContext = {
  user: User;
  session: Session;
};

/** 支援「個人登入」或「已授權家庭公用終端」的請求上下文 */
export type ActorContext =
  | { kind: 'user'; user: User; session: Session }
  | { kind: 'terminal'; terminal: VerifiedTerminal };

/**
 * 取得稽核紀錄與操作權限歸屬（相容個人登入與已授權家庭公用終端）
 */
export function getActorAttribution(actor: ActorContext): {
  actorId: string;
  requestId?: string;
  isAdminOrTerminal: boolean;
} {
  if (actor.kind === 'terminal') {
    return {
      actorId: actor.terminal.createdById,
      requestId: `terminal:${actor.terminal.id}`,
      isAdminOrTerminal: true,
    };
  }
  return {
    actorId: actor.user.id,
    isAdminOrTerminal: actor.user.role === 'ADMIN',
  };
}

// ── 自訂錯誤 ─────────────────────────────────────────────────

/**
 * 認證/授權失敗時拋出的錯誤。
 * 攜帶 HTTP status code 與 JSON 回應，方便 API route 統一處理。
 */
export class AuthError extends Error {
  public readonly status: number;
  public readonly response: NextResponse;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.response = NextResponse.json(
      { error: message },
      { status },
    );
  }
}

// ── 中間件函數 ───────────────────────────────────────────────

/**
 * 驗證當前請求的身份。
 * 從 httpOnly cookie 取出 session token 並驗證。
 *
 * @returns 已驗證的使用者與 session
 * @throws {AuthError} 401 — 未登入或 session 已失效
 *
 * @example
 * ```ts
 * export async function GET() {
 *   const { user, session } = await requireAuth();
 *   // ...
 * }
 * ```
 */
export async function requireAuth(): Promise<AuthenticatedContext> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (!token) {
    throw new AuthError(401, '未登入');
  }

  const result = await validateSession(token);

  if (!result) {
    throw new AuthError(401, '登入已過期，請重新登入');
  }

  // 強制要求更改密碼的使用者先變更密碼
  if (result.user.mustChangePassword) {
    throw new AuthError(403, '請先更改密碼');
  }

  return result;
}

/**
 * 驗證當前請求的身份，但不檢查 mustChangePassword。
 * 適用於更改密碼、登出、取得個人資訊等必須在密碼變更前可存取的端點。
 *
 * @returns 已驗證的使用者與 session
 * @throws {AuthError} 401 — 未登入或 session 已失效
 */
export async function requireAuthAllowRestricted(): Promise<AuthenticatedContext> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (!token) {
    throw new AuthError(401, '未登入');
  }

  const result = await validateSession(token);

  if (!result) {
    throw new AuthError(401, '登入已過期，請重新登入');
  }

  return result;
}

/**
 * 驗證當前請求的身份，並要求使用者為 ADMIN 角色。
 *
 * @returns 已驗證的管理員使用者與 session
 * @throws {AuthError} 401 — 未登入或 session 已失效
 * @throws {AuthError} 403 — 權限不足
 *
 * @example
 * ```ts
 * export async function POST() {
 *   const { user } = await requireAdmin();
 *   // 只有管理員能執行到這裡
 * }
 * ```
 */
export async function requireAdmin(): Promise<AuthenticatedContext> {
  const ctx = await requireAuth();

  if (ctx.user.role !== 'ADMIN') {
    throw new AuthError(403, '權限不足');
  }

  return ctx;
}

/**
 * 嘗試取得當前登入的使用者資訊。
 * 與 requireAuth 不同，此函數不會拋出錯誤，
 * 適用於可選認證的場景。
 *
 * @returns 已驗證的使用者與 session，或未登入時回傳 null
 *
 * @example
 * ```ts
 * const ctx = await getCurrentUser();
 * if (ctx) {
 *   // 已登入
 * } else {
 *   // 未登入
 * }
 * ```
 */
export async function getCurrentUser(): Promise<AuthenticatedContext | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;

    if (!token) return null;

    return await validateSession(token);
  } catch {
    return null;
  }
}

/**
 * 取得當前請求身分（優先個人登入 Session，否則檢查已授權的家庭公用終端）。
 * 不會拋出錯誤，適用於 Layout 與 Server Components。
 */
export async function getCurrentActor(): Promise<ActorContext | null> {
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(COOKIE_NAME)?.value;
    if (sessionToken) {
      const result = await validateSession(sessionToken);
      if (result) {
        return { kind: 'user', user: result.user, session: result.session };
      }
    }

    const terminalToken = cookieStore.get(TERMINAL_COOKIE_NAME)?.value;
    if (terminalToken) {
      const terminal = await validateTerminal(terminalToken);
      if (terminal) {
        return { kind: 'terminal', terminal };
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * 要求為「已登入個人帳號」或「已授權家庭公用終端」。
 */
export async function requireTerminalOrAuth(options?: {
  allowRestricted?: boolean;
}): Promise<ActorContext> {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(COOKIE_NAME)?.value;

  if (sessionToken) {
    const result = await validateSession(sessionToken);
    if (result) {
      if (!options?.allowRestricted && result.user.mustChangePassword) {
        throw new AuthError(403, '請先更改密碼');
      }
      return { kind: 'user', user: result.user, session: result.session };
    }
  }

  const terminalToken = cookieStore.get(TERMINAL_COOKIE_NAME)?.value;
  if (terminalToken) {
    const terminal = await validateTerminal(terminalToken);
    if (terminal) {
      return { kind: 'terminal', terminal };
    }
  }

  throw new AuthError(401, '未登入或終端尚未授權');
}

// ── CSRF Origin 驗證 ─────────────────────────────────────────

/** 需要 Origin 驗證的 HTTP 方法（會修改資料的操作） */
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * 驗證請求的 Origin 是否合法。
 * 對 POST/PUT/PATCH/DELETE 檢查 Origin（或 Referer）header
 * 是否與 APP_ORIGIN 同源，以防範 CSRF 攻擊。
 *
 * @returns 驗證失敗時回傳 NextResponse（403），成功時回傳 null
 */
export function validateOrigin(req: NextRequest): NextResponse | null {
  if (!MUTATING_METHODS.has(req.method)) return null;

  const appOrigin = process.env.APP_ORIGIN;
  // 生產環境必須設定 APP_ORIGIN，否則拒絕所有 mutating 請求
  if (!appOrigin) {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { error: '伺服器配置錯誤' },
        { status: 500 },
      );
    }
    return null; // 開發環境跳過
  }

  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');

  // 優先檢查 Origin header
  if (origin) {
    if (origin !== appOrigin) {
      return NextResponse.json(
        { error: '請求來源不合法' },
        { status: 403 },
      );
    }
    return null;
  }

  // Origin 不存在時檢查 Referer
  if (referer) {
    try {
      const refererUrl = new URL(referer);
      const expectedUrl = new URL(appOrigin);
      if (refererUrl.origin !== expectedUrl.origin) {
        return NextResponse.json(
          { error: '請求來源不合法' },
          { status: 403 },
        );
      }
      return null;
    } catch {
      return NextResponse.json(
        { error: '無效的 Referer' },
        { status: 403 },
      );
    }
  }

  // Origin 與 Referer 都不存在 — 拒絕修改型請求
  // 正常瀏覽器的 POST/PUT/PATCH/DELETE 一定會帶 Origin
  return NextResponse.json(
    { error: '缺少來源標頭' },
    { status: 403 },
  );
}

// ── Route Handler Wrapper ────────────────────────────────────

/**
 * Route handler 的型別定義。
 * Next.js App Router route handler 的第二個參數包含動態路由 params。
 */
type RouteContext = { params: Promise<Record<string, string>> };

/**
 * 包裝需要認證的 route handler。
 * 自動執行 requireAuth()，並在 AuthError 時回傳正確的 HTTP status。
 *
 * @example
 * ```ts
 * export const GET = withAuth(async ({ user }, _req) => {
 *   return NextResponse.json({ user });
 * });
 * ```
 */
export function withAuth(
  handler: (ctx: AuthenticatedContext, req: NextRequest, routeCtx: RouteContext) => Promise<NextResponse>,
) {
  return async (req: NextRequest, routeCtx: RouteContext) => {
    try {
      // CSRF Origin 驗證
      const originError = validateOrigin(req);
      if (originError) return originError;

      const ctx = await requireAuth();
      return await handler(ctx, req, routeCtx);
    } catch (e) {
      if (e instanceof AuthError) return e.response;
      throw e;
    }
  };
}

/**
 * 包裝需要管理員權限的 route handler。
 * 自動執行 requireAdmin()，並在 AuthError 時回傳正確的 HTTP status。
 *
 * @example
 * ```ts
 * export const POST = withAdmin(async ({ user }, req) => {
 *   const body = await req.json();
 *   // 只有管理員能執行到這裡
 *   return NextResponse.json({ success: true });
 * });
 * ```
 */
export function withAdmin(
  handler: (ctx: AuthenticatedContext, req: NextRequest, routeCtx: RouteContext) => Promise<NextResponse>,
) {
  return async (req: NextRequest, routeCtx: RouteContext) => {
    try {
      // CSRF Origin 驗證
      const originError = validateOrigin(req);
      if (originError) return originError;

      const ctx = await requireAdmin();
      return await handler(ctx, req, routeCtx);
    } catch (e) {
      if (e instanceof AuthError) return e.response;
      throw e;
    }
  };
}

/**
 * 包裝允許受限使用者（須更改密碼）存取的 route handler。
 * 使用 requireAuthAllowRestricted()，不檢查 mustChangePassword。
 * 適用於 /api/me (GET)、/api/me/password、/api/auth/logout 等端點。
 *
 * @example
 * ```ts
 * export const GET = withAuthAllowRestricted(async ({ user }) => {
 *   return NextResponse.json({ user });
 * });
 * ```
 */
export function withAuthAllowRestricted(
  handler: (ctx: AuthenticatedContext, req: NextRequest, routeCtx: RouteContext) => Promise<NextResponse>,
) {
  return async (req: NextRequest, routeCtx: RouteContext) => {
    try {
      // CSRF Origin 驗證
      const originError = validateOrigin(req);
      if (originError) return originError;

      const ctx = await requireAuthAllowRestricted();
      return await handler(ctx, req, routeCtx);
    } catch (e) {
      if (e instanceof AuthError) return e.response;
      throw e;
    }
  };
}

/**
 * 包裝允許「家庭公用終端」或「已登入使用者」存取的 route handler。
 * 僅用於明確開放給家庭公用終端的功能端點（健康／行事曆／用車預約／家族通訊錄），
 * handler 內仍須依 ctx.kind === 'terminal' 執行嚴格的資料範圍與操作權限控管。
 */
export function withTerminalOrAuth(
  handler: (ctx: ActorContext, req: NextRequest, routeCtx: RouteContext) => Promise<NextResponse>,
  options?: { allowRestricted?: boolean },
) {
  return async (req: NextRequest, routeCtx: RouteContext) => {
    try {
      const originError = validateOrigin(req);
      if (originError) return originError;

      const ctx = await requireTerminalOrAuth(options);
      return await handler(ctx, req, routeCtx);
    } catch (e) {
      if (e instanceof AuthError) return e.response;
      throw e;
    }
  };
}
