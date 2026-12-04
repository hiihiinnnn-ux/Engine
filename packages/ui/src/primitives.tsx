"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";

export function Dialog({
  title,
  close,
  closeLabel,
  children,
}: {
  title: string;
  close: () => void;
  closeLabel: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onClose={close}
    >
      <div className="row dialog-heading">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="outline"
          onClick={() => ref.current?.close()}
        >
          {closeLabel}
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Pill({
  children,
  good,
}: {
  children: ReactNode;
  good?: boolean;
}) {
  return <span className={good ? "pill good" : "pill"}>{children}</span>;
}

export function Table({
  columns,
  rows,
  empty,
}: {
  columns: string[];
  rows: ReactNode[][];
  empty: string;
}) {
  if (!rows.length) return <div className="empty">{empty}</div>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, position) => (
                <td key={position}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
