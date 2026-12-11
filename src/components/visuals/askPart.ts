/** Lets a visual say "the student clicked this part", where asking about it is possible. */
import { createContext, useContext } from 'react'

export const AskPart = createContext<((name: string) => void) | null>(null)

export const useAskPart = (): ((name: string) => void) | null => useContext(AskPart)
