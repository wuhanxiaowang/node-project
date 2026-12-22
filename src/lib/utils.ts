import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: Date | string | null): string {
  if (!date) return '';
  return new Date(date).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function getTimeEmoji(hour: number): string {
  if (hour >= 6 && hour < 11) return '🌅';
  if (hour >= 11 && hour < 14) return '🌞';
  if (hour >= 14 && hour < 18) return '☀️';
  if (hour >= 18 && hour < 21) return '🌇';
  return '🌙';
}

export function getGreeting(): string {
  const h = new Date().getHours();
  if (h >= 6 && h < 11) return '早上好';
  if (h >= 11 && h < 14) return '中午好';
  if (h >= 14 && h < 18) return '下午好';
  if (h >= 18 && h < 21) return '傍晚好';
  return '晚上好';
}
