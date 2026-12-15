import { create } from 'zustand';

/** In-app replacements for window.prompt / window.confirm */
export type DialogSpec =
  | { kind: 'text'; title: string; label: string; initial?: string; confirm: string; resolve: (v: string | null) => void }
  | { kind: 'confirm'; title: string; body?: string; confirm: string; danger?: boolean; resolve: (v: boolean) => void };

export const useDialog = create<{ open: DialogSpec | null }>()(() => ({ open: null }));

export function askText(o: { title: string; label: string; initial?: string; confirm?: string }): Promise<string | null> {
  return new Promise((resolve) =>
    useDialog.setState({ open: { kind: 'text', confirm: 'Save', ...o, resolve } }),
  );
}

export function askConfirm(o: { title: string; body?: string; confirm?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) =>
    useDialog.setState({ open: { kind: 'confirm', confirm: 'OK', ...o, resolve } }),
  );
}
