import { Gauge, Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { slowInfo, watchLowData } from '../lib/lowData'
import { useApp } from '../store'
import { Modal } from './Dialog'

/** The snail: why MyMedia is in slow connection mode and what waits. A speed test corrects a wrong estimate. */
export function LowDataDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const set = useApp((s) => s.set)
  const [info, setInfo] = useState(slowInfo)
  useEffect(() => watchLowData(() => setInfo(slowInfo())), [])
  const go = (to: { speedOpen: true } | { settingsOpen: true }) => {
    onClose()
    set(to)
  }
  return (
    <Modal title={t('sync.lowData')} onClose={onClose} closeButton>
      <p>{t(`lowDataInfo.why.${info.reason ?? 'none'}`)}</p>
      {info.reason && <p>{t('lowDataInfo.waits')}</p>}
      {info.testable && <p className="hint">{t('lowDataInfo.wrong')}</p>}
      <div className="actions">
        {info.testable && (
          <button className="btn" onClick={() => go({ speedOpen: true })}>
            <Gauge size={16} /> {t('speed.test')}
          </button>
        )}
        {info.reason === 'setting' && (
          <button className="btn" onClick={() => go({ settingsOpen: true })}>
            <Settings size={16} /> {t('nav.settings')}
          </button>
        )}
        <button className="btn primary" onClick={onClose}>
          {t('common.ok')}
        </button>
      </div>
    </Modal>
  )
}
