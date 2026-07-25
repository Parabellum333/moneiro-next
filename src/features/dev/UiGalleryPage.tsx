import { useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '@/i18n'
import devEn from '@/i18n/locales/en/dev'
import devRo from '@/i18n/locales/ro/dev'
import { PSEUDO_LANGUAGES, pseudoBundle, pseudoEnabled } from '@/i18n/pseudo'
import { Info, Plus, Settings2, Trash2 } from 'lucide-react'
import {
  Alert,
  Badge,
  BottomSheet,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Dropdown,
  EmptyState,
  IconButton,
  Input,
  Logo,
  Modal,
  Select,
  Skeleton,
  Switch,
  Tabs,
  Tooltip,
  useToast,
} from '@/components/ui'
import type { ToastTone } from '@/components/ui'

// The `dev` namespace ships ONLY with this dev-only gallery — it is never routed in
// production (see src/app/routes.tsx) and is deliberately absent from the lazy
// backend glob, so it never reaches the production bundle. Register it directly.
i18n.addResourceBundle('en', 'dev', devEn, true, true)
i18n.addResourceBundle('ro', 'dev', devRo, true, true)
// …including its pseudo-locale variants, so the gallery is covered by the 5A.2
// expansion/RTL probes like every other namespace.
if (pseudoEnabled) {
  for (const tag of PSEUDO_LANGUAGES) i18n.addResourceBundle(tag, 'dev', pseudoBundle(devEn, tag), true, true)
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      <Card>
        <div className="flex flex-wrap items-start gap-4">{children}</div>
      </Card>
    </section>
  )
}

/**
 * Development-only gallery of every UI primitive and its states. Never included
 * in the production route table (see src/app/routes.tsx).
 */
export function UiGalleryPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'dev'])
  const { toast } = useToast()
  const [modalOpen, setModalOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [tab, setTab] = useState('one')
  const [checked, setChecked] = useState(true)
  const [switched, setSwitched] = useState(true)

  const fireToast = (tone: ToastTone) =>
    toast({ message: t('dev:toastMessage'), tone })

  return (
    <div className="flex flex-col gap-10 pb-16">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-ink">{t('dev:title')}</h1>
        <p className="text-base text-ink-muted">{t('dev:subtitle')}</p>
      </header>

      <Section title="Logo">
        <div className="flex flex-wrap items-center gap-6">
          <Logo variant="full" className="h-8" />
          <Logo variant="symbol" className="h-8" />
          <span className="text-primary">
            <Logo variant="mono" className="h-8" />
          </span>
        </div>
      </Section>

      <Section title="Button">
        <Button>{t('common:save')}</Button>
        <Button variant="secondary">{t('common:cancel')}</Button>
        <Button variant="ghost">{t('common:edit')}</Button>
        <Button variant="positive">{t('common:confirm')}</Button>
        <Button variant="danger">{t('common:delete')}</Button>
        <Button loading>{t('common:loading')}</Button>
        <Button disabled>{t('common:save')}</Button>
        <Button leadingIcon={<Plus className="h-4 w-4" />}>{t('navigation:add')}</Button>
      </Section>

      <Section title="IconButton">
        <IconButton label={t('common:edit')} icon={<Settings2 className="h-5 w-5" />} />
        <IconButton
          label={t('common:delete')}
          variant="surface"
          icon={<Trash2 className="h-5 w-5" />}
        />
        <IconButton
          label={t('navigation:add')}
          variant="primary"
          icon={<Plus className="h-5 w-5" />}
        />
      </Section>

      <Section title="Input & Select">
        <div className="grid w-full gap-4 sm:grid-cols-2">
          <Input
            label={t('dev:sampleLabel')}
            placeholder={t('dev:samplePlaceholder')}
            hint={t('dev:sampleHelp')}
          />
          <Input
            label={t('dev:sampleLabel')}
            placeholder={t('dev:samplePlaceholder')}
            error={t('dev:sampleError')}
            defaultValue="—"
          />
          <Select
            label={t('dev:sampleLabel')}
            options={[
              { value: '1', label: t('dev:optionOne') },
              { value: '2', label: t('dev:optionTwo') },
              { value: '3', label: t('dev:optionThree') },
            ]}
          />
          <Input label={t('dev:sampleLabel')} disabled placeholder="disabled" />
        </div>
      </Section>

      <Section title="Checkbox & Switch">
        <Checkbox
          label={t('dev:optionOne')}
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />
        <Checkbox label={t('dev:optionTwo')} defaultChecked={false} />
        <Checkbox label={t('dev:optionThree')} disabled />
        <Switch
          label={t('dev:optionOne')}
          checked={switched}
          onChange={(e) => setSwitched(e.target.checked)}
        />
        <Switch label={t('dev:optionTwo')} disabled />
      </Section>

      <Section title="Badge">
        <Badge>{t('dev:optionOne')}</Badge>
        <Badge tone="primary">{t('dev:optionOne')}</Badge>
        <Badge tone="positive">{t('dev:optionTwo')}</Badge>
        <Badge tone="warning">{t('dev:optionThree')}</Badge>
        <Badge tone="danger">{t('common:delete')}</Badge>
      </Section>

      <Section title="Alert">
        <div className="flex w-full flex-col gap-3">
          <Alert tone="info" title="Info">
            {t('dev:sampleHelp')}
          </Alert>
          <Alert tone="positive" title="Positive">
            {t('dev:sampleHelp')}
          </Alert>
          <Alert tone="warning" title="Warning">
            {t('dev:sampleHelp')}
          </Alert>
          <Alert tone="danger" title="Danger">
            {t('dev:sampleHelp')}
          </Alert>
        </div>
      </Section>

      <Section title="Overlays">
        <Button onClick={() => setModalOpen(true)}>{t('dev:openModal')}</Button>
        <Button variant="secondary" onClick={() => setSheetOpen(true)}>
          {t('dev:openSheet')}
        </Button>
        <Dropdown
          trigger={(props) => (
            <Button variant="secondary" {...props}>
              {t('common:open')}
            </Button>
          )}
          items={[
            {
              key: 'edit',
              label: t('common:edit'),
              icon: <Settings2 className="h-4 w-4" />,
              onSelect: () => fireToast('info'),
            },
            {
              key: 'delete',
              label: t('common:delete'),
              tone: 'danger',
              icon: <Trash2 className="h-4 w-4" />,
              onSelect: () => fireToast('danger'),
            },
          ]}
        />
        <Tooltip label={t('dev:tooltipText')}>
          <IconButton label={t('dev:tooltipText')} icon={<Info className="h-5 w-5" />} />
        </Tooltip>
      </Section>

      <Section title="Toast">
        <Button onClick={() => fireToast('info')}>{t('dev:showToast')}</Button>
        <Button variant="positive" onClick={() => fireToast('positive')}>
          {t('dev:showToast')}
        </Button>
        <Button variant="danger" onClick={() => fireToast('danger')}>
          {t('dev:showToast')}
        </Button>
      </Section>

      <Section title="Tabs">
        <Tabs
          aria-label={t('dev:title')}
          value={tab}
          onValueChange={setTab}
          items={[
            {
              value: 'one',
              label: t('dev:optionOne'),
              content: <p className="text-ink-muted">{t('dev:optionOne')}</p>,
            },
            {
              value: 'two',
              label: t('dev:optionTwo'),
              content: <p className="text-ink-muted">{t('dev:optionTwo')}</p>,
            },
            {
              value: 'three',
              label: t('dev:optionThree'),
              content: <p className="text-ink-muted">{t('dev:optionThree')}</p>,
            },
          ]}
        />
      </Section>

      <Section title="Card & Skeleton">
        <Card className="w-full max-w-sm">
          <CardHeader title={t('dev:sampleLabel')} description={t('dev:sampleHelp')} />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <div className="mt-2 flex items-center gap-3">
              <Skeleton circle className="h-10 w-10" />
              <Skeleton className="h-4 w-24" />
            </div>
          </div>
        </Card>
      </Section>

      <Section title="EmptyState">
        <EmptyState
          icon={Info}
          title={t('money:today.accountStepTitle')}
          description={t('money:today.accountStepBody')}
          actions={<Button>{t('money:today.ctaAddAccount')}</Button>}
        />
      </Section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('dev:modalTitle')}
        closeLabel={t('common:close')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button onClick={() => setModalOpen(false)}>{t('common:save')}</Button>
          </>
        }
      >
        {t('dev:modalBody')}
      </Modal>

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t('dev:modalTitle')}
        closeLabel={t('common:close')}
      >
        {t('dev:modalBody')}
      </BottomSheet>
    </div>
  )
}
