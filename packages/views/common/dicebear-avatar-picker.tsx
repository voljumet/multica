"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Dices } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@multica/ui/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@multica/ui/components/ui/select";
import { TooltipHint } from "@multica/ui/components/common/tooltip-hint";
import { useT } from "../i18n";

const STYLES = [
  { value: "adventurer", label: "Adventurer" },
  { value: "adventurer-neutral", label: "Adventurer Neutral" },
  { value: "big-ears", label: "Big Ears" },
  { value: "bottts-neutral", label: "Robots" },
  { value: "croodles", label: "Croodles" },
  { value: "fun-emoji", label: "Fun Emoji" },
  { value: "lorelei", label: "Lorelei" },
  { value: "micah", label: "Micah" },
  { value: "notionists", label: "Notionists" },
  { value: "open-peeps", label: "Open Peeps" },
  { value: "personas", label: "Personas" },
  { value: "pixel-art", label: "Pixel Art" },
  { value: "shapes", label: "Shapes" },
  { value: "thumbs", label: "Thumbs" },
] as const;

type StyleValue = (typeof STYLES)[number]["value"];

/** Dicebear schema fields that are layout/background knobs, not drawable parts. */
const NON_PART_OPTIONS = new Set(["backgroundType"]);

type PartCatalog = Record<string, string[]>;

// One fetch per style for the lifetime of the tab; Dicebear's part lists don't
// change at runtime, so there's nothing to invalidate.
const schemaCache = new Map<StyleValue, Promise<PartCatalog>>();

function humanize(key: string) {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

function fetchParts(style: StyleValue): Promise<PartCatalog> {
  let promise = schemaCache.get(style);
  if (!promise) {
    promise = fetch(`https://api.dicebear.com/9.x/${style}/schema.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((schema: { properties?: Record<string, unknown> } | null) => {
        const parts: PartCatalog = {};
        for (const [key, def] of Object.entries(schema?.properties ?? {})) {
          if (NON_PART_OPTIONS.has(key)) continue;
          const enumValues = (def as { items?: { enum?: unknown } })?.items?.enum;
          if (
            Array.isArray(enumValues) &&
            enumValues.length > 1 &&
            enumValues.every((v) => typeof v === "string")
          ) {
            parts[key] = enumValues;
          }
        }
        return parts;
      })
      .catch(() => ({}));
    schemaCache.set(style, promise);
  }
  return promise;
}

function dicebearUrl(
  style: StyleValue,
  seed: string,
  overrides: Record<string, string>,
) {
  const params = new URLSearchParams({ seed });
  for (const [key, value] of Object.entries(overrides)) params.set(key, value);
  return `https://api.dicebear.com/9.x/${style}/svg?${params.toString()}`;
}

function randomSeed() {
  return Math.random().toString(36).slice(2, 10);
}

function pickOtherValue(values: string[], current: string | undefined): string {
  let next = values[Math.floor(Math.random() * values.length)]!;
  while (values.length > 1 && next === current) {
    next = values[Math.floor(Math.random() * values.length)]!;
  }
  return next;
}

interface DicebearAvatarPickerProps {
  onSelect: (url: string) => void;
  trigger: React.ReactElement;
}

export function DicebearAvatarPicker({
  onSelect,
  trigger,
}: DicebearAvatarPickerProps) {
  const { t } = useT("common");
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<StyleValue>("adventurer-neutral");
  const [seed, setSeed] = useState(randomSeed);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [parts, setParts] = useState<PartCatalog>({});
  const requestRef = useRef(0);

  useEffect(() => {
    const requestId = ++requestRef.current;
    setParts({});
    fetchParts(style).then((catalog) => {
      if (requestRef.current === requestId) setParts(catalog);
    });
  }, [style]);

  const url = dicebearUrl(style, seed, overrides);

  const handleSelect = useCallback(() => {
    onSelect(url);
    setOpen(false);
  }, [url, onSelect]);

  const reroll = () => {
    setSeed(randomSeed());
    setOverrides({});
  };

  const shufflePart = (key: string) => {
    setOverrides((prev) => ({
      ...prev,
      [key]: pickOtherValue(parts[key] ?? [], prev[key]),
    }));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent className="w-64 space-y-3 p-3" align="start">
        <Select
          value={style}
          onValueChange={(v) => {
            setStyle(v as StyleValue);
            setSeed(randomSeed());
            setOverrides({});
          }}
          items={STYLES}
        >
          <SelectTrigger size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STYLES.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex justify-center">
          <img
            src={url}
            alt={t(($) => $.avatar_upload.preview)}
            className="h-24 w-24 rounded-full bg-muted"
          />
        </div>

        {Object.keys(parts).length > 0 && (
          <div className="flex flex-wrap gap-1">
            {Object.entries(parts).map(([key, values]) => (
              <TooltipHint
                key={key}
                label={`${t(($) => $.avatar_upload.roll)} · ${humanize(key)}`}
              >
                <button
                  type="button"
                  onClick={() => shufflePart(key)}
                  disabled={values.length <= 1}
                  className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-ring hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {humanize(key)}
                </button>
              </TooltipHint>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1 gap-1 text-xs"
            onClick={reroll}
          >
            <Dices className="h-3.5 w-3.5" />
            {t(($) => $.avatar_upload.roll)}
          </Button>
          <Button
            type="button"
            size="sm"
            className="flex-1 gap-1 text-xs"
            onClick={handleSelect}
          >
            <Check className="h-3.5 w-3.5" />
            {t(($) => $.avatar_upload.use_this)}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
