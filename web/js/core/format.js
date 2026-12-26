// Formatting helpers: number coercion, casing, byte sizes and dates.

import { getLanguage } from './i18n.js';

// formatDate writes a date in the console language, with Latin digits as in
// the rest of the console: "25 ديسمبر 2026" or "25 December 2026".
export function formatDate(value) {
  const d = new Date(value || NaN);
  if (Number.isNaN(d.getTime())) return '—';
  const locale = getLanguage() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

// formatDateTime adds the time, for lists where the hour matters.
export function formatDateTime(value) {
  const d = new Date(value || NaN);
  if (Number.isNaN(d.getTime())) return '—';
  const locale = getLanguage() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}

// formatAgo writes how long ago something happened: "3 hours ago".
export function formatAgo(value, now = Date.now()) {
  const d = new Date(value || NaN);
  if (Number.isNaN(d.getTime())) return '—';
  const minutes = Math.round((d.getTime() - now) / 60000);
  const [amount, unit] = Math.abs(minutes) < 60 ? [minutes, 'minute']
    : Math.abs(minutes) < 60 * 48 ? [Math.round(minutes / 60), 'hour']
      : [Math.round(minutes / 1440), 'day'];
  const locale = getLanguage() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(amount, unit);
}

export function formatTime(value) {
  const locale = getLanguage() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

export function formatMoney(value) {
  return `${num(value).toFixed(2)} ${getLanguage() === 'ar' ? 'ج.م' : 'EGP'}`;
}

export function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function upper(v, fallback) {
  return String(v || fallback).toUpperCase();
}

export function capitalize(s) {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

// joinList joins names with the comma of the language.
export const joinList = (items) => items.join(getLanguage() === 'ar' ? '، ' : ', ');
