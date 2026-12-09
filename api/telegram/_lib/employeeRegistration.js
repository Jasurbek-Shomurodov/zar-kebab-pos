// New employees link Telegram before their salary profile exists (migration
// 248). The bot only records who pressed Start; Salaries creates the profile,
// rate and link together once it sees the registration is linked.

export function employeeRegistrationLinkedMessage() {
  return '✅ Telegram подключён. Администратор завершит добавление сотрудника.'
}

export function employeeRegistrationAlreadyLinkedMessage() {
  return 'Этот Telegram-аккаунт уже привязан к другому сотруднику. Обратитесь к администратору.'
}

// Returns 'linked', 'invalid' (unknown/expired/used token, or already claimed
// by someone else) or 'already_linked' (this Telegram account belongs to an
// existing, non-archived employee).
export async function linkEmployeeRegistration(supabase, { token, user, chat, now = new Date() }) {
  const nowIso = now.toISOString()
  const telegramUserId = String(user.id)
  const { data: registration, error: findError } = await supabase
    .from('employee_telegram_registrations')
    .select('token, telegram_user_id, linked_at')
    .eq('token', token)
    .is('consumed_at', null)
    .gt('expires_at', nowIso)
    .maybeSingle()
  if (findError) throw findError
  if (!registration) return 'invalid'
  if (registration.linked_at && String(registration.telegram_user_id || '') !== telegramUserId) return 'invalid'

  const { data: existingLink, error: linkError } = await supabase
    .from('employee_salary_telegram_links')
    .select('salary_profile_id, salary_profile:employee_salary_profiles(deleted_at)')
    .eq('telegram_user_id', telegramUserId)
    .maybeSingle()
  if (linkError) throw linkError
  if (existingLink && !existingLink.salary_profile?.deleted_at) return 'already_linked'

  const { data: updated, error: updateError } = await supabase
    .from('employee_telegram_registrations')
    .update({
      telegram_user_id: telegramUserId,
      chat_id: String(chat.id),
      username: user.username || '',
      linked_at: nowIso,
    })
    .eq('token', token)
    .is('consumed_at', null)
    .gt('expires_at', nowIso)
    .select('token')
    .maybeSingle()
  if (updateError) throw updateError
  return updated ? 'linked' : 'invalid'
}

// An existing employee's one-time link (Employees/Salaries QR). Returns
// { status: 'not_found' } when the token is not an existing employee's (it may
// be a new-employee registration), 'already_linked' when this Telegram account
// or chat belongs to another active employee, 'invalid' when the token was used
// meanwhile, or 'linked' with the profile id. An archived employee's link to
// the same account is released first, matching migration 248.
export async function linkExistingEmployeeTelegram(supabase, { token, user, chat, now = new Date() }) {
  const nowIso = now.toISOString()
  const telegramUserId = String(user.id)
  const chatId = String(chat.id)
  const { data: link, error: findError } = await supabase
    .from('employee_salary_telegram_links')
    .select('salary_profile_id')
    .eq('link_token', token)
    .gt('link_token_expires_at', nowIso)
    .maybeSingle()
  if (findError) throw findError
  if (!link) return { status: 'not_found' }

  for (const [column, value] of [['telegram_user_id', telegramUserId], ['chat_id', chatId]]) {
    const { data: other, error: otherError } = await supabase
      .from('employee_salary_telegram_links')
      .select('salary_profile_id, salary_profile:employee_salary_profiles(deleted_at)')
      .eq(column, value)
      .neq('salary_profile_id', link.salary_profile_id)
      .maybeSingle()
    if (otherError) throw otherError
    if (!other) continue
    if (!other.salary_profile?.deleted_at) return { status: 'already_linked' }
    const { error: releaseError } = await supabase
      .from('employee_salary_telegram_links')
      .delete()
      .eq('salary_profile_id', other.salary_profile_id)
    if (releaseError) throw releaseError
  }

  const { data: updated, error: updateError } = await supabase
    .from('employee_salary_telegram_links')
    .update({
      telegram_user_id: telegramUserId,
      chat_id: chatId,
      username: user.username || '',
      preferred_language: 'ru',
      notifications_enabled: true,
      link_token: null,
      link_token_expires_at: null,
      linked_at: nowIso,
      updated_at: nowIso,
    })
    .eq('salary_profile_id', link.salary_profile_id)
    .eq('link_token', token)
    .select('salary_profile_id')
    .maybeSingle()
  if (updateError) throw updateError
  return updated ? { status: 'linked', salaryProfileId: updated.salary_profile_id } : { status: 'invalid' }
}
