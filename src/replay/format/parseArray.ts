import { z } from 'zod';

export function failFastReplayArray<Element>(
  element: z.ZodType<Element>,
  bounds: { readonly min?: number; readonly max?: number } = {},
) {
  return z.custom<unknown[]>(Array.isArray, 'Expected array').transform((entries, context) => {
    if (bounds.min !== undefined && entries.length < bounds.min) {
      context.addIssue({ code: 'too_small', origin: 'array', minimum: bounds.min, inclusive: true });
      return z.NEVER;
    }
    if (bounds.max !== undefined && entries.length > bounds.max) {
      context.addIssue({ code: 'too_big', origin: 'array', maximum: bounds.max, inclusive: true });
      return z.NEVER;
    }
    const parsed: Element[] = [];
    for (let index = 0; index < entries.length; index++) {
      const result = element.safeParse(entries[index]);
      if (!result.success) {
        for (const issue of result.error.issues) context.addIssue({ ...issue, path: [index, ...issue.path] });
        return z.NEVER;
      }
      parsed.push(result.data);
    }
    return parsed;
  });
}

/**
 * A keyed map whose size is checked before any entry is read, so an abusive payload costs one key
 * count and not a parse of everything in it.
 */
export function failFastReplayRecord<Value>(
  isKey: (key: string) => boolean,
  value: z.ZodType<Value>,
  bounds: { readonly max: number },
) {
  return z
    .custom<Record<string, unknown>>(
      (input) => input !== null && typeof input === 'object' && !Array.isArray(input),
      'Expected object',
    )
    .transform((input, context) => {
      const keys = Object.keys(input);
      if (keys.length > bounds.max) {
        context.addIssue({ code: 'custom', message: `At most ${bounds.max} entries` });
        return z.NEVER;
      }
      const parsed: Record<string, Value> = {};
      for (const key of keys) {
        if (!isKey(key)) {
          context.addIssue({ code: 'custom', message: 'Invalid key', path: [key] });
          return z.NEVER;
        }
        const result = value.safeParse(input[key]);
        if (!result.success) {
          for (const issue of result.error.issues) context.addIssue({ ...issue, path: [key, ...issue.path] });
          return z.NEVER;
        }
        parsed[key] = result.data;
      }
      return parsed;
    });
}
