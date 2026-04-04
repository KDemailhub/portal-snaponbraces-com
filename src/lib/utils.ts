import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatDate = (d: string | Date) => format(new Date(d), 'dd/MM/yyyy');
export const formatDateTime = (d: string | Date) => format(new Date(d), 'dd/MM/yyyy HH:mm');
