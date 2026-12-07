"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  className?: string;
  align?: "left" | "right" | "center";
  /** hidden in the mobile card view */
  mobile?: false;
}

/**
 * DataTable is a table on wide screens and a stack of cards on phones. The
 * first column is the card title; the rest become label/value pairs.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  href,
  onRowClick,
  caption,
  dense,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  href?: (row: T) => string | undefined;
  onRowClick?: (row: T) => void;
  caption?: string;
  dense?: boolean;
}) {
  const align = (a?: string) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left");
  return (
    <>
      <div className="hidden overflow-x-auto rounded-2xl border bg-card shadow-[var(--shadow-card)] md:block">
        <table className="w-full text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b bg-muted/50">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn("px-4 py-2.5 text-xs font-semibold text-muted-foreground", align(c.align), c.className)}>
                  {c.header}
                </th>
              ))}
              {(href || onRowClick) && <th className="w-8" aria-hidden />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const link = href?.(r);
              return (
                <tr
                  key={rowKey(r)}
                  className={cn("border-b last:border-0", (link || onRowClick) && "cursor-pointer hover:bg-accent/60")}
                  onClick={onRowClick ? () => onRowClick(r) : undefined}
                >
                  {columns.map((c, i) => (
                    <td key={c.key} className={cn("px-4", dense ? "py-2" : "py-3", align(c.align), c.className)}>
                      {i === 0 && link ? (
                        <Link href={link} className="font-medium hover:underline">
                          {c.cell(r)}
                        </Link>
                      ) : (
                        c.cell(r)
                      )}
                    </td>
                  ))}
                  {(link || onRowClick) && (
                    <td className="pr-3 text-muted-foreground">
                      <ChevronRight className="size-4" aria-hidden />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 md:hidden" aria-label={caption}>
        {rows.map((r) => {
          const link = href?.(r);
          const [first, ...rest] = columns;
          const inner = (
            <div className="rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)]">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 font-medium">{first.cell(r)}</div>
                {link && <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                {rest
                  .filter((c) => c.mobile !== false)
                  .map((c) => (
                    <div key={c.key} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{c.header}</dt>
                      <dd className="break-words">{c.cell(r)}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          );
          return (
            <li key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {link ? (
                <Link href={link} className="block rounded-2xl">
                  {inner}
                </Link>
              ) : (
                inner
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
