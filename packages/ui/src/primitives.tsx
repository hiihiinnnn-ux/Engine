"use client";
import { useEffect, useRef, type ReactNode } from "react";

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
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onClose={close}
      onCancel={close}
    >
      <div className="row dialog-heading">
        <h2 id="dialog-title">{title}</h2>
        <button type="button" className="outline" onClick={close}>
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
