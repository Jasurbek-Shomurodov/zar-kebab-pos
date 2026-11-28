import { useState } from 'react'
import { Plus, Trash2, Eye, EyeOff } from 'lucide-react'
import { Modal, closeDialogLabel, MoneyField, ProfitMarginPreview } from './menuFormFields'

export function OptionGroupsEditor({ value = [], onChange, lang, parentCost = '' }) {
  const [pendingDeleteIndex, setPendingDeleteIndex] = useState(null)

  function updateOption(optionIndex, patch) {
    onChange(value.map((option, index) => index === optionIndex ? { ...option, ...patch } : option))
  }

  function addOption() {
    onChange([
      ...value,
      {
        id: `option-${Date.now()}`,
        name_uz: '',
        name_ru: '',
        name_en: '',
        price: '',
        cost_price: '',
        stock_count: '',
        public_hidden: false,
        waiter_hidden: false,
      },
    ])
  }

  function removeOption(index) {
    onChange(value.filter((_, itemIndex) => itemIndex !== index))
    setPendingDeleteIndex(null)
  }

  const labels = {
    title: lang === 'uz' ? 'Variantlar' : lang === 'ru' ? 'Варианты' : 'Variants',
    add: lang === 'uz' ? 'Variant qo‘shish' : lang === 'ru' ? 'Добавить вариант' : 'Add variant',
    nameUz: lang === 'uz' ? 'Nomi (UZ)' : lang === 'ru' ? 'Название (UZ)' : 'Name (UZ)',
    nameRu: lang === 'uz' ? 'Nomi (RU)' : lang === 'ru' ? 'Название (RU)' : 'Name (RU)',
    nameEn: lang === 'uz' ? 'Nomi (EN)' : lang === 'ru' ? 'Название (EN)' : 'Name (EN)',
    price: lang === 'uz' ? 'Narx' : lang === 'ru' ? 'Цена' : 'Price',
    cost: lang === 'uz' ? 'Haqiqiy tannarx' : lang === 'ru' ? 'Реальная себестоимость' : 'Real cost',
    stock: lang === 'uz' ? 'Qoldiq' : lang === 'ru' ? 'Остаток' : 'Stock',
    visibility: lang === 'uz' ? 'Ko‘rinish' : lang === 'ru' ? 'Видимость' : 'Visibility',
    publicMenu: lang === 'uz' ? 'Ommaviy menyu' : lang === 'ru' ? 'Публичное меню' : 'Public menu',
    waiterMenu: lang === 'uz' ? 'Ofitsiant menyusi' : lang === 'ru' ? 'Меню официанта' : 'Waiter menu',
    visible: lang === 'uz' ? 'Ko‘rinadi' : lang === 'ru' ? 'Видно' : 'Visible',
    hidden: lang === 'uz' ? 'Yashirilgan' : lang === 'ru' ? 'Скрыто' : 'Hidden',
    empty: lang === 'uz' ? 'Mahsulotda variantlar bo‘lsa qo‘shing.' : lang === 'ru' ? 'Добавьте варианты, если они есть у товара.' : 'Add variants when this item has choices.',
    deleteTitle: lang === 'uz' ? 'Variantni o‘chirish' : lang === 'ru' ? 'Удалить вариант' : 'Delete variant',
    deletePrompt: lang === 'uz'
      ? 'Bu variantni o‘chirishni xohlaysizmi? Bu amal mahsulot saqlanganda qo‘llanadi.'
      : lang === 'ru'
        ? 'Удалить этот вариант? Изменение будет применено после сохранения товара.'
        : 'Delete this variant? The change will be applied when the product is saved.',
    cancel: lang === 'uz' ? 'Bekor qilish' : lang === 'ru' ? 'Отмена' : 'Cancel',
    confirmDelete: lang === 'uz' ? 'Variantni o‘chirish' : lang === 'ru' ? 'Удалить вариант' : 'Delete variant',
  }

  const pendingDeleteOption = pendingDeleteIndex === null ? null : value[pendingDeleteIndex]
  const pendingDeleteName = pendingDeleteOption
    ? (pendingDeleteOption[`name_${lang}`] || pendingDeleteOption.name_ru || pendingDeleteOption.name_uz || pendingDeleteOption.name_en || '')
    : ''

  return (
    <>
    <div className="rounded-xl border border-[#e4e1de] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <label className="ws-heading flex items-center gap-2">{labels.title}<span className="ws-count">{value.length}</span></label>
        <button
          type="button"
          onClick={addOption}
          className="ws-btn ws-btn-outline ws-btn-sm"
        >
          <Plus size={13} />
          {labels.add}
        </button>
      </div>

      {value.length === 0 ? (
        <p className="ws-caption rounded-[10px] border border-dashed border-[#dcd9d6] bg-[#f6f5f3] px-3 py-3">{labels.empty}</p>
      ) : (
        <div className="space-y-3">
          {value.map((option, optionIndex) => {
            const hasOwnCost = String(option.cost_price ?? '').trim() !== ''
            const effectiveCost = hasOwnCost ? option.cost_price : parentCost
            return (
            <div key={option.id || optionIndex} className="min-w-0 rounded-[10px] border border-[#e4e1de] bg-[#f6f5f3] p-3">
              <div className="grid min-w-0 gap-2 md:grid-cols-3">
                <label className="min-w-0">
                  <span className="ws-caption mb-1 block font-medium">{labels.nameUz}</span>
                  <input
                    type="text"
                    value={option.name_uz}
                    onChange={event => updateOption(optionIndex, { name_uz: event.target.value })}
                    placeholder={labels.nameUz}
                    className="ws-input"
                  />
                </label>
                <label className="min-w-0">
                  <span className="ws-caption mb-1 block font-medium">{labels.nameRu}</span>
                  <input
                    type="text"
                    value={option.name_ru}
                    onChange={event => updateOption(optionIndex, { name_ru: event.target.value })}
                    placeholder={labels.nameRu}
                    className="ws-input"
                  />
                </label>
                <label className="min-w-0">
                  <span className="ws-caption mb-1 block font-medium">{labels.nameEn}</span>
                  <input
                    type="text"
                    value={option.name_en}
                    onChange={event => updateOption(optionIndex, { name_en: event.target.value })}
                    placeholder={labels.nameEn}
                    className="ws-input"
                  />
                </label>
              </div>
              <div className="mt-3 grid min-w-0 items-end gap-3 xl:grid-cols-[minmax(0,1fr)_auto]">
                <div className="grid min-w-0 gap-3 sm:grid-cols-3">
                  <MoneyField
                    label={labels.price}
                    value={option.price}
                    onChange={event => updateOption(optionIndex, { price: event.target.value })}
                    placeholder={labels.price}
                    labelClassName="ws-caption mb-1.5 flex h-10 items-end font-medium leading-4"
                    className="ws-input tabular-nums"
                  />
                  <MoneyField
                    label={labels.cost}
                    value={option.cost_price}
                    onChange={event => updateOption(optionIndex, { cost_price: event.target.value })}
                    placeholder={String(parentCost || '').trim() || labels.cost}
                    labelClassName="ws-caption mb-1.5 flex h-10 items-end font-medium leading-4"
                    className="ws-input tabular-nums"
                  />
                  <label className="min-w-0">
                    <span className="ws-caption mb-1.5 flex h-10 items-end font-medium leading-4">{labels.stock}</span>
                    <input
                      type="number"
                      min="0"
                      value={option.stock_count}
                      onChange={event => updateOption(optionIndex, { stock_count: event.target.value })}
                      placeholder={labels.stock}
                      className="ws-input tabular-nums"
                    />
                  </label>
                </div>
                <div className="min-w-0">
                  <span className="ws-caption mb-1.5 flex h-10 items-end font-medium leading-4">{labels.visibility}</span>
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="ws-segmented !grid min-w-0 flex-1 grid-cols-2 xl:flex-none">
                      {[
                        ['public_hidden', labels.publicMenu],
                        ['waiter_hidden', labels.waiterMenu],
                      ].map(([field, menuLabel]) => {
                        const hidden = !!option[field]
                        return (
                          <button
                            key={field}
                            type="button"
                            onClick={() => updateOption(optionIndex, { [field]: !hidden })}
                            title={`${menuLabel}: ${hidden ? labels.hidden : labels.visible}`}
                            aria-label={`${menuLabel}: ${hidden ? labels.hidden : labels.visible}`}
                            aria-pressed={!hidden}
                            className={`min-w-0 !px-3 !text-[13px] xl:min-w-[132px] ${hidden ? '' : '!text-[#1d7a52]'}`}
                          >
                            {hidden ? <EyeOff size={14} className="flex-shrink-0" /> : <Eye size={14} className="flex-shrink-0" />}
                            <span className="truncate">{menuLabel}</span>
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteIndex(optionIndex)}
                      aria-label={labels.deleteTitle}
                      title={labels.deleteTitle}
                      className="ws-btn ws-btn-ghost ws-btn-danger ws-btn-sm ws-btn-icon !h-11 !w-11"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="mt-2">
                <ProfitMarginPreview price={option.price} cost={effectiveCost} lang={lang} inheritedCost={!hasOwnCost} />
              </div>
            </div>
            )
          })}
        </div>
      )}
    </div>
    {pendingDeleteOption && (
      <Modal
        variant="alert"
        size="sm"
        title={labels.deleteTitle}
        onClose={() => setPendingDeleteIndex(null)}
        closeLabel={closeDialogLabel(lang)}
        footer={<>
          <button
            type="button"
            onClick={() => setPendingDeleteIndex(null)}
            className="ws-btn ws-btn-outline"
          >
            {labels.cancel}
          </button>
          <button
            type="button"
            onClick={() => removeOption(pendingDeleteIndex)}
            className="ws-btn ws-btn-danger-solid"
          >
            <Trash2 size={15} />
            {labels.confirmDelete}
          </button>
        </>}
      >
        {pendingDeleteName && (
          <p className="break-words text-sm font-semibold text-[#22201d]">
            {pendingDeleteName}
          </p>
        )}
        <p className="ws-muted mt-2">
          {labels.deletePrompt}
        </p>
      </Modal>
    )}
    </>
  )
}
