/**
 * Validation for chat widget settings. These values end up in the embed
 * script on customers' websites, so every field is checked for type and
 * format, not only for its name.
 */

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RADIUS = /^\d{1,2}(?:px)?$/;
const FONT_FAMILY = /^[\w\s,'"-]{1,100}$/;

const POSITIONS = ["bottom-right", "bottom-left"] as const;
const SIZES = ["small", "medium", "large"] as const;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
type Validator<T> = (value: unknown) => Result<T>;

const ok = <T>(value: T) => ({ ok: true as const, value });
const fail = (error: string) => ({ ok: false as const, error });

const color: Validator<string> = (v) =>
  typeof v === "string" && HEX_COLOR.test(v) ? ok(v) : fail("must be a hex color like #22C55E");

const bool: Validator<boolean> = (v) =>
  typeof v === "boolean" ? ok(v) : fail("must be true or false");

const text =
  (max: number): Validator<string> =>
  (v) => {
    if (typeof v !== "string") return fail("must be text");
    if (v.length > max) return fail(`must be at most ${max} characters`);
    return ok(v);
  };

const oneOf =
  (values: readonly string[]): Validator<string> =>
  (v) =>
    typeof v === "string" && values.includes(v)
      ? ok(v)
      : fail(`must be one of: ${values.join(", ")}`);

const imageUrl: Validator<string> = (v) => {
  if (v === "" || v === null) return ok("");
  if (typeof v !== "string" || v.length > 2048) return fail("must be a URL");
  try {
    const url = new URL(v);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return fail("must start with http:// or https://");
    }
    return ok(url.toString());
  } catch {
    return fail("must be a valid URL");
  }
};

const radius: Validator<string> = (v) => {
  if (typeof v !== "string" || !RADIUS.test(v.trim())) {
    return fail("must be a number of pixels like 16px");
  }
  const trimmed = v.trim();
  return ok(trimmed.endsWith("px") ? trimmed : `${trimmed}px`);
};

const fontFamily: Validator<string> = (v) =>
  typeof v === "string" && FONT_FAMILY.test(v)
    ? ok(v)
    : fail("may only contain letters, numbers, spaces, commas, quotes and dashes");

export const WIDGET_SETTING_VALIDATORS = {
  bubble_position: oneOf(POSITIONS),
  bubble_color: color,
  bubble_icon: text(16),
  bubble_icon_url: imageUrl,
  bubble_size: oneOf(SIZES),
  bubble_animation: bool,
  tooltip_text: text(200),
  window_primary_color: color,
  window_background_color: color,
  window_border_radius: radius,
  window_font_family: fontFamily,
  window_header_title: text(100),
  window_header_subtitle: text(200),
  company_logo_url: imageUrl,
  use_logo_as_bubble: bool,
  opening_message: text(1000),
  opening_message_enabled: bool,
} satisfies Record<string, Validator<string> | Validator<boolean>>;

export type WidgetSettingKey = keyof typeof WIDGET_SETTING_VALIDATORS;

type ValidatedValue<V> = V extends Validator<infer T> ? T : never;

export type WidgetSettingValues = {
  [K in WidgetSettingKey]: ValidatedValue<(typeof WIDGET_SETTING_VALIDATORS)[K]>;
};

/**
 * Keeps only known fields and validates each one. Unknown fields (id,
 * project_id, bot_id, ...) are ignored.
 */
export function validateWidgetSettings(body: Record<string, unknown>): {
  values: Partial<WidgetSettingValues>;
  errors: Partial<Record<WidgetSettingKey, string>>;
} {
  const values: Record<string, unknown> = {};
  const errors: Partial<Record<WidgetSettingKey, string>> = {};

  for (const key of Object.keys(WIDGET_SETTING_VALIDATORS) as WidgetSettingKey[]) {
    if (!(key in body)) continue;
    const result = WIDGET_SETTING_VALIDATORS[key](body[key]);
    if (result.ok) values[key] = result.value;
    else errors[key] = result.error;
  }

  return { values: values as Partial<WidgetSettingValues>, errors };
}
