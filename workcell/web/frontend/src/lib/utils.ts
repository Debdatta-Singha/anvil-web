import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** A message as the backend writes it, lower-case and run on, as a sentence on its own. */
export function sentence(message: string): string {
  return message.charAt(0).toUpperCase() + message.slice(1)
}
