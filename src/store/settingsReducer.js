import { syncLangAddress } from './reducerHelpers.js'

export function settingsReducer(state, action) {
  switch (action.type) {
    case 'SET_LANG':
      localStorage.setItem('zk_lang', action.payload)
      localStorage.setItem('zk_lang_chosen', '1')
      syncLangAddress(action.payload)
      return { ...state, lang: action.payload }

    case 'SET_SETTINGS': {
      const next = { ...state.settings, ...action.payload }
      localStorage.setItem('zk_settings', JSON.stringify(next))
      return { ...state, settings: next }
    }

    case 'SET_PAST_MONTH_EXPENSE_ENTRY': {
      const next = { ...state.settings, pastMonthExpenseEntry: action.payload === true }
      localStorage.setItem('zk_settings', JSON.stringify(next))
      return { ...state, settings: next }
    }

    default:
      return state
  }
}
