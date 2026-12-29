export interface MessageContext {
  named?: (key: string) => unknown;
  values?: Record<string, unknown>;
}

/**
 * 轻量消息编译器：仅解析 `{key}` 命名插值，原样保留 `|`、`@`、`%` 等字符。
 * 既避免 vue-i18n 默认编译器将标题和数学绝对值公式中的 `|` 误判为复数分支截断，
 * 也让生产构建可使用 runtime-only 版 vue-i18n 剔除运行时编译器体积。
 */
export function plainMessageCompiler(
  message: unknown,
): (ctx: MessageContext) => string {
  const text = typeof message === 'string' ? message : String(message ?? '');
  if (!text.includes('{')) {
    return () => text;
  }
  return (ctx: MessageContext) =>
    text.replace(/\{(\w+)\}/g, (_raw, key: string) => {
      const value = ctx?.named ? ctx.named(key) : ctx?.values?.[key];
      return value == null ? `{${key}}` : String(value);
    });
}
