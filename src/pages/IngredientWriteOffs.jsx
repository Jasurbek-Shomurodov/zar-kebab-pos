import React from 'react'
import AppShell from '../components/AppShell'
import { useIngredientTabs } from '../components/IngredientNavigation'
import StockWriteOffs from '../components/StockWriteOffs'
import { useApp } from '../store/AppContext'
import { useAuth } from '../contexts/AuthContext'
import { canEditFeature } from '../lib/permissions'

export default function IngredientWriteOffs() {
  const { state } = useApp()
  const { profile } = useAuth()
  const lang = state.lang || 'ru'
  const { title, tabs } = useIngredientTabs(lang)
  return (
    <AppShell title={title} tabs={tabs}>
      <div className="min-h-full bg-[#f6f5f3]">
        <div className="ws-page">
          <StockWriteOffs lang={lang} canManage={canEditFeature(profile, 'ingredients')} />
        </div>
      </div>
    </AppShell>
  )
}
