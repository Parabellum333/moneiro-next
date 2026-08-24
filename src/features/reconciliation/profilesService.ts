import { getSupabaseClient } from '@/lib/supabase/client'
import type {
  StatementImportProfileInsert,
  StatementImportProfileRow,
  StatementImportProfileUpdate,
} from '@/lib/supabase/database.types'
import type { ProfileConfig, SignConvention } from './profileMapping'
import type { Delimiter } from './parsers/csv'

/**
 * Data access for synced CSV mapping profiles (statement_import_profiles). The
 * table stores only the column shape + parsing options — no credentials, no
 * account number, no file content. Available on all of the household's devices.
 */

export interface ImportProfile {
  id: string
  name: string
  institutionName: string | null
  accountId: string | null
  config: ProfileConfig
  isArchived: boolean
  updatedAt: string
}

const SELECT =
  'id, name, institution_name, account_id, delimiter, encoding, has_header, ' +
  'date_format, decimal_separator, thousands_separator, sign_convention, ' +
  'column_mapping, is_archived, updated_at'

function toProfile(row: StatementImportProfileRow): ImportProfile {
  return {
    id: row.id,
    name: row.name,
    institutionName: row.institution_name,
    accountId: row.account_id,
    isArchived: row.is_archived,
    updatedAt: row.updated_at,
    config: {
      delimiter: row.delimiter as Delimiter,
      encoding: row.encoding,
      hasHeader: row.has_header,
      dateFormat: row.date_format,
      decimalSeparator: row.decimal_separator as '.' | ',',
      thousandsSeparator: (row.thousands_separator as '.' | ',' | ' ' | null) ?? null,
      signConvention: row.sign_convention as SignConvention,
      columnMapping: (row.column_mapping ?? {}) as Record<string, string>,
    },
  }
}

export async function listProfiles(
  householdId: string,
  archived = false,
): Promise<ImportProfile[]> {
  const { data, error } = await getSupabaseClient()
    .from('statement_import_profiles')
    .select(SELECT)
    .eq('household_id', householdId)
    .eq('is_archived', archived)
    .order('name', { ascending: true })
    .returns<StatementImportProfileRow[]>()
  if (error) throw error
  return (data ?? []).map(toProfile)
}

export interface SaveProfileInput {
  householdId: string
  name: string
  institutionName?: string | null
  accountId?: string | null
  config: ProfileConfig
}

export async function createProfile(input: SaveProfileInput): Promise<ImportProfile> {
  const row: StatementImportProfileInsert = {
    household_id: input.householdId,
    name: input.name,
    institution_name: input.institutionName ?? null,
    account_id: input.accountId ?? null,
    format: 'csv',
    delimiter: input.config.delimiter,
    encoding: input.config.encoding,
    has_header: input.config.hasHeader,
    date_format: input.config.dateFormat,
    decimal_separator: input.config.decimalSeparator,
    thousands_separator: input.config.thousandsSeparator,
    sign_convention: input.config.signConvention,
    column_mapping: input.config.columnMapping,
  }
  const { data, error } = await getSupabaseClient()
    .from('statement_import_profiles')
    .insert(row)
    .select(SELECT)
    .single<StatementImportProfileRow>()
  if (error) throw error
  return toProfile(data)
}

export interface UpdateProfileInput {
  id: string
  name?: string
  institutionName?: string | null
  accountId?: string | null
  config?: ProfileConfig
}

export async function updateProfile(input: UpdateProfileInput): Promise<void> {
  const patch: Record<string, unknown> = {}
  if (input.name !== undefined) patch.name = input.name
  if (input.institutionName !== undefined) patch.institution_name = input.institutionName
  if (input.accountId !== undefined) patch.account_id = input.accountId
  if (input.config) {
    patch.delimiter = input.config.delimiter
    patch.encoding = input.config.encoding
    patch.has_header = input.config.hasHeader
    patch.date_format = input.config.dateFormat
    patch.decimal_separator = input.config.decimalSeparator
    patch.thousands_separator = input.config.thousandsSeparator
    patch.sign_convention = input.config.signConvention
    patch.column_mapping = input.config.columnMapping
  }
  const { error } = await getSupabaseClient()
    .from('statement_import_profiles')
    .update(patch as unknown as StatementImportProfileUpdate)
    .eq('id', input.id)
  if (error) throw error
}

/** Archives a profile (no physical delete). */
export async function archiveProfile(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_statement_import_profile', {
    p_profile_id: id,
  })
  if (error) throw error
}

export async function restoreProfile(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_statement_import_profile', {
    p_profile_id: id,
  })
  if (error) throw error
}
