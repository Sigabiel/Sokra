import type { CSSProperties } from "react";
import { Label } from "@/components/ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import {
  setThemePreference,
  type Theme,
  type ThemePreference,
  useSystemTheme,
  useThemePreference,
} from "@/lib/theme.ts";
import { Section } from "./Section.tsx";

const CHOICES = ["system", "light", "dark"] as const satisfies readonly ThemePreference[];

/** Light or dark, as pictures of the app (docs/mockups/Settings.html, Theming). */
export function ThemingSection() {
  const t = useT();
  const preference = useThemePreference();
  const system = useSystemTheme();
  return (
    <Section id="theming" title={t("settings.theming.title")} description={t("settings.theming.description")}>
      <RadioGroup
        value={preference}
        onValueChange={(value) => setThemePreference(value as ThemePreference)}
        aria-label={t("settings.theming.title")}
        className="md:grid-cols-3"
      >
        {CHOICES.map((choice) => (
          <Label
            key={choice}
            htmlFor={`theme-${choice}`}
            className="flex cursor-pointer items-stretch gap-0 overflow-hidden rounded-md border bg-card leading-normal hover:border-line-strong has-data-[state=checked]:border-primary has-data-[state=checked]:ring-1 has-data-[state=checked]:ring-primary max-md:h-24 md:flex-col"
          >
            <span className="relative w-32 shrink-0 border-r md:h-32 md:w-full md:border-r-0 md:border-b">
              <AppPicture theme={choice === "dark" ? "dark" : "light"} />
              {choice === "system" && (
                <AppPicture
                  theme="dark"
                  style={{ clipPath: "polygon(58% 0, 100% 0, 100% 100%, 42% 100%)" }}
                />
              )}
            </span>
            <span className="flex min-w-0 flex-1 items-start gap-2.5 px-3.5 py-3">
              <RadioGroupItem id={`theme-${choice}`} value={choice} className="mt-0.5" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold">{t(`settings.theming.${choice}`)}</span>
                <span className="type-small text-muted-foreground">
                  {t(`settings.theming.${choice}Note`, { theme: system })}
                </span>
              </span>
            </span>
          </Label>
        ))}
      </RadioGroup>
    </Section>
  );
}

/** The app in miniature. `data-theme` gives it the tokens of that theme, whatever the app shows. */
function AppPicture({ theme, style }: { theme: Theme; style?: CSSProperties }) {
  return (
    <svg
      data-theme={theme}
      viewBox="0 0 300 132"
      preserveAspectRatio="xMinYMid slice"
      aria-hidden="true"
      className="absolute inset-0 size-full"
      style={style}
    >
      <path className="fill-background" d="M0 0h300v132H0z" />
      <path className="fill-muted" d="M0 0h70v132H0z" />
      <path className="stroke-border" d="M70.5 0v132" />
      <rect className="fill-foreground" x="10" y="14" width="34" height="6" rx="3" />
      <rect className="fill-accent" x="8" y="32" width="54" height="14" rx="4" />
      <g className="fill-muted-foreground">
        <rect x="14" y="37" width="30" height="4" rx="2" />
        <rect x="14" y="55" width="36" height="4" rx="2" />
        <rect x="14" y="71" width="26" height="4" rx="2" />
      </g>
      <rect className="fill-foreground" x="88" y="16" width="96" height="8" rx="4" />
      <rect className="fill-card stroke-border" x="88.5" y="38.5" width="190" height="76" rx="8" />
      <rect className="fill-foreground" x="102" y="52" width="120" height="5" rx="2.5" />
      <rect className="fill-muted-foreground" x="102" y="65" width="150" height="4" rx="2" />
      <rect className="fill-primary" x="102" y="87" width="52" height="16" rx="5" />
      <rect className="fill-concept-soft" x="162" y="87" width="40" height="16" rx="5" />
      <rect className="fill-concept" x="169" y="93" width="26" height="4" rx="2" />
    </svg>
  );
}
