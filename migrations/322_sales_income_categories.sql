-- Let income received from Uzum, Yandex and catering be recorded in Accounting.
-- They are earned income: every report already counts any income category other
-- than investor_support as other income, so no reporting function changes.

alter table if exists public.expenses
  drop constraint if exists expenses_category_check;

alter table if exists public.expenses
  add constraint expenses_category_check
  check (category in (
    'salary_cook',
    'salary_manager',
    'salary_waiter',
    'salary_other',
    'salary_one_time',
    'products_bazaar',
    'charcoal',
    'equipment',
    'utilities',
    'tax',
    'rent',
    'delivery',
    'marketing',
    'repair',
    'investment',
    'other',
    'investor_support',
    'other_income',
    'uzum_income',
    'yandex_income',
    'catering_income'
  ));
