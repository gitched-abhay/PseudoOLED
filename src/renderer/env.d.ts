/// <reference types="vite/client" />
import type { PseudoApi } from '@shared/api'

declare global {
  interface Window {
    pseudo: PseudoApi
  }
}

export {}
