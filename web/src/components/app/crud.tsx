"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { ActionButton, FormDialog, type Field } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import { useI18n } from "@/lib/i18n";

/**
 * CrudPage is the shared list + create/edit dialog used by the master-data
 * screens (locations, teams, qualifications, absence types and so on).
 */
export function CrudPage<T extends { id: string }>({
  title,
  subtitle,
  newLabel,
  path,
  query,
  columns,
  fields,
  empty,
  toForm,
  transform,
  saved,
  canEdit = true,
  canCreate,
  deletable,
  extraActions,
  rowHref,
  headerExtra,
}: {
  title: string;
  subtitle?: string;
  newLabel: string;
  path: string;
  query?: Record<string, string | number | boolean | null | undefined>;
  columns: Column<T>[];
  fields: Field[] | ((editing: T | null) => Field[]);
  empty: Record<string, unknown>;
  toForm: (row: T) => Record<string, unknown>;
  transform?: (v: Record<string, unknown>) => unknown;
  saved: string;
  canEdit?: boolean;
  /** show the new button; defaults to canEdit */
  canCreate?: boolean;
  deletable?: (row: T) => boolean;
  extraActions?: (row: T) => React.ReactNode;
  rowHref?: (row: T) => string;
  headerExtra?: React.ReactNode;
}) {
  const { t } = useI18n();
  const q = useApi<T[]>(path, query);
  const [editing, setEditing] = useState<T | null>(null);
  const [open, setOpen] = useState(false);
  const f = typeof fields === "function" ? fields(editing) : fields;
  const actionCol: Column<T> = {
    key: "_actions",
    header: <span className="sr-only">{t("common.actions")}</span>,
    align: "right",
    cell: (r) => (
      <div className="flex justify-end gap-1">
        {extraActions?.(r)}
        {canEdit && (
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setEditing(r);
              setOpen(true);
            }}
            aria-label={t("common.edit")}
          >
            <Pencil />
          </Button>
        )}
        {canEdit && deletable?.(r) && (
          <ActionButton
            label={t("common.delete")}
            title={t("common.deleteConfirm")}
            variant="ghost"
            icon={<Trash2 />}
            method="DELETE"
            path={`${path}/${r.id}`}
            invalidate={[path]}
            success={t("common.deleted")}
          />
        )}
      </div>
    ),
  };
  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {headerExtra}
            {(canCreate ?? canEdit) && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setOpen(true);
                }}
                data-testid="crud-new"
              >
                <Plus /> {newLabel}
              </Button>
            )}
          </>
        }
      />
      <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
        {(rows) => (
          <DataTable rows={rows} rowKey={(r) => r.id} caption={title} columns={canEdit || extraActions ? [...columns, actionCol] : columns} href={rowHref} />
        )}
      </Q>
      <FormDialog
        key={editing?.id ?? "new"}
        open={open}
        onOpenChange={setOpen}
        title={editing ? t("common.edit") : newLabel}
        path={editing ? `${path}/${editing.id}` : path}
        method={editing ? "PUT" : "POST"}
        initial={editing ? toForm(editing) : empty}
        transform={transform}
        fields={f}
        invalidate={[path]}
        success={saved}
      />
    </>
  );
}
