import { useTranslation } from 'react-i18next'

/** "All media (photos, videos, documents)": what is between brackets is smaller, for the title of the page (the menu says only "All media"). */
export function AllMediaLabel() {
  const { t } = useTranslation()
  const [name, detail] = t('nav.allMediaTitle').split(/ (?=\()/)
  return (
    <>
      {name} {detail && <small className="label-detail">{detail}</small>}
    </>
  )
}
