import type { AlertButton, AlertOptions } from 'react-native';

type Dialog = {title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions};
const queue: Dialog[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

export const appAlerts = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    queue.push({ title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }], options });
    notify();
  },
  current: () => queue[0],
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  finish(dialog: Dialog, callback?: () => void) {
    if (queue[0] !== dialog) return;
    queue.shift();
    notify();
    callback?.();
  },
};
