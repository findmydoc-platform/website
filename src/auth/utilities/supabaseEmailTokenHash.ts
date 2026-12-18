import { z } from 'zod'

export const supabaseEmailTokenHashSchema = z.string().regex(/^[a-f0-9]{56}$/)
