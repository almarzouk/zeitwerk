"use client";

import { useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useMutate } from "@/lib/api/hooks";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type FieldType =
  | "text"
  | "email"
  | "password"
  | "number"
  | "date"
  | "time"
  | "datetime"
  | "select"
  | "textarea"
  | "checkbox"
  | "color";

export interface Field {
  name: string;
  label: string;
  type?: FieldType;
  options?: { value: string; label: string }[];
  required?: boolean;
  hint?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  /** spans both grid columns */
  wide?: boolean;
  /** shown only when it returns true for the current values */
  when?: (v: Record<string, unknown>) => boolean;
}

export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-10 w-full rounded-xl border border-input bg-card px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function FieldControl({
  field,
  value,
  onChange,
  error,
}: {
  field: Field;
  value: unknown;
  onChange: (v: unknown) => void;
  error?: string;
}) {
  const id = useId();
  const type = field.type ?? "text";
  const common = {
    id,
    name: field.name,
    required: field.required,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error || field.hint ? `${id}-desc` : undefined,
  };
  let control: React.ReactNode;
  switch (type) {
    case "checkbox":
      return (
        <div className={cn("flex items-start gap-2.5", field.wide && "sm:col-span-2")}>
          <input
            {...common}
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
            className="mt-0.5 size-4 rounded border-input accent-[var(--primary)]"
          />
          <div>
            <Label htmlFor={id} className="font-normal">
              {field.label}
            </Label>
            {field.hint && (
              <p id={`${id}-desc`} className="text-xs text-muted-foreground">
                {field.hint}
              </p>
            )}
          </div>
        </div>
      );
    case "select":
      control = (
        <NativeSelect {...common} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {!field.required && <option value="">–</option>}
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      );
      break;
    case "textarea":
      control = (
        <Textarea {...common} value={String(value ?? "")} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} rows={3} />
      );
      break;
    case "number":
      control = (
        <Input
          {...common}
          type="number"
          inputMode="decimal"
          value={value === undefined || value === null ? "" : String(value)}
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        />
      );
      break;
    case "datetime":
      control = <Input {...common} type="datetime-local" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
      break;
    case "color":
      control = (
        <Input {...common} type="color" className="h-10 w-20 p-1" value={String(value ?? "#3048c9")} onChange={(e) => onChange(e.target.value)} />
      );
      break;
    default:
      control = (
        <Input
          {...common}
          type={type}
          value={String(value ?? "")}
          placeholder={field.placeholder}
          autoComplete={type === "password" ? "new-password" : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
  return (
    <div className={cn("space-y-1.5", field.wide && "sm:col-span-2")}>
      <Label htmlFor={id}>
        {field.label}
        {field.required && <span className="text-destructive"> *</span>}
      </Label>
      {control}
      {(error || field.hint) && (
        <p id={`${id}-desc`} className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
          {error || field.hint}
        </p>
      )}
    </div>
  );
}

/** FormFields renders a two-column grid of fields bound to a value map. */
export function FormFields({
  fields,
  values,
  setValues,
  errors,
}: {
  fields: Field[];
  values: Record<string, unknown>;
  setValues: (v: Record<string, unknown>) => void;
  errors: Record<string, string>;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields
        .filter((f) => !f.when || f.when(values))
        .map((f) => (
          <FieldControl
            key={f.name}
            field={f}
            value={values[f.name]}
            error={errors[f.name]}
            onChange={(v) => setValues({ ...values, [f.name]: v })}
          />
        ))}
    </div>
  );
}

/**
 * FormDialog edits or creates a record. The API's field errors appear under
 * the fields; everything else shows as a toast.
 */
export function FormDialog<O = unknown>({
  open,
  onOpenChange,
  title,
  description,
  fields,
  initial,
  method = "POST",
  path,
  transform,
  invalidate,
  success,
  submitLabel,
  onDone,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  fields: Field[];
  initial: Record<string, unknown>;
  method?: string;
  path: string;
  transform?: (v: Record<string, unknown>) => unknown;
  invalidate?: string[];
  success?: string;
  submitLabel?: string;
  onDone?: (out: O) => void;
  children?: (values: Record<string, unknown>) => React.ReactNode;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, unknown>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setValues(initial);
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const m = useMutate<unknown, O>({
    method,
    path,
    invalidate,
    success,
    silentFields: true,
    onSuccess: (out) => {
      onOpenChange(false);
      onDone?.(out);
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setErrors({});
            m.mutate(transform ? transform(values) : values, {
              onError: (err) => setErrors(err.fields),
            });
          }}
          className="space-y-5"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <FormFields fields={fields} values={values} setValues={setValues} errors={errors} />
          {children?.(values)}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={m.isPending}>
              {m.isPending && <Loader2 className="animate-spin" />}
              {submitLabel ?? t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** toLocalInput converts an ISO timestamp to a datetime-local value in Berlin time. */
export function toLocalInput(ts: string | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  const p = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
  return p.replace(" ", "T");
}

/** fromLocalInput turns a Berlin datetime-local value into an ISO timestamp with offset. */
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const [date, time] = v.split("T");
  // Find Berlin's offset for that wall-clock time.
  const guess = new Date(`${date}T${time}:00Z`);
  const berlin = new Date(guess.toLocaleString("en-US", { timeZone: "Europe/Berlin" }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  const offMin = Math.round((berlin.getTime() - utc.getTime()) / 60000);
  const sign = offMin >= 0 ? "+" : "-";
  const a = Math.abs(offMin);
  return `${date}T${time}:00${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

/**
 * ActionButton runs a write after an optional confirmation with a note field
 * (used for approve, reject, acknowledge and similar decisions).
 */
export function ActionButton<O = unknown>({
  label,
  title,
  description,
  path,
  method = "POST",
  body,
  withNote,
  noteLabel,
  invalidate,
  success,
  variant = "default",
  size = "sm",
  icon,
  confirm = true,
  testId,
  disabled,
}: {
  label: string;
  title?: string;
  description?: string;
  path: string;
  method?: string;
  body?: Record<string, unknown>;
  withNote?: boolean;
  noteLabel?: string;
  invalidate?: string[];
  success?: string;
  variant?: "default" | "outline" | "destructive" | "ghost" | "secondary";
  size?: "sm" | "default";
  icon?: React.ReactNode;
  confirm?: boolean;
  testId?: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const m = useMutate<unknown, O>({ method, path, invalidate, success, onSuccess: () => setOpen(false) });
  const run = () => m.mutate(withNote ? { ...(body ?? {}), note } : body ?? (method === "DELETE" ? undefined : {}));
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        data-testid={testId}
        disabled={disabled || m.isPending}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (confirm) {
            setNote("");
            setOpen(true);
          } else run();
        }}
      >
        {m.isPending && !open ? <Loader2 className="animate-spin" /> : icon}
        {label}
      </Button>
      {confirm && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-md" onClick={(e) => e.stopPropagation()}>
            <DialogHeader>
              <DialogTitle>{title ?? label}</DialogTitle>
              {description && <DialogDescription>{description}</DialogDescription>}
            </DialogHeader>
            {withNote && (
              <div className="space-y-1.5">
                <Label htmlFor="action-note">{noteLabel ?? t("common.note")}</Label>
                <Textarea id="action-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant={variant === "outline" || variant === "ghost" ? "default" : variant} onClick={run} disabled={m.isPending}>
                {m.isPending && <Loader2 className="animate-spin" />}
                {label}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
