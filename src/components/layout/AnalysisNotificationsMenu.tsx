import { Dropdown } from '@heroui/react/dropdown'
import { useNavigate } from '@tanstack/react-router'
import { Bell, FlaskConical } from 'lucide-react'
import { useAnalysisNotifications } from '../../hooks/useAnalysisNotifications'
import type { AnalysisRunListEntry } from '../../hooks/useGearOptimizer'
import type { WorkspaceMenuPlacement } from './WorkspaceFrame'

function readyLabel(run: AnalysisRunListEntry) {
  if (run.status === 'partial') return 'Partial analysis ready'
  if (run.status === 'stale') return 'Historical analysis ready'
  return 'Analysis ready'
}

function activeLabel(run: AnalysisRunListEntry) {
  return run.status === 'running' ? 'Analysis running' : 'Analysis queued'
}

export function AnalysisNotificationsMenu({
  groupId,
  userId,
  placement,
}: {
  groupId: string | null
  userId: string | null
  placement: WorkspaceMenuPlacement
}) {
  const { unread, active } = useAnalysisNotifications(groupId, userId)
  const navigate = useNavigate()
  const count = unread.length
  const currentRun = active.find((run) => run.status === 'running') ?? active[0]
  const label = count ? 'Analysis ready' : currentRun ? activeLabel(currentRun) : null
  const Icon = count ? Bell : FlaskConical

  const entries = [
    ...unread.map((run) => ({ run, title: readyLabel(run) })),
    ...active.map((run) => ({ run, title: activeLabel(run) })),
  ]

  return (
    <>
      <span role="status" className="sr-only">
        {count ? `${count} ${count === 1 ? 'analysis is' : 'analyses are'} ready to open.` : ''}
      </span>
      {label ? (
        <Dropdown>
          <Dropdown.Trigger
            aria-label={label}
            className={`button button--sm button--tertiary button--icon-only relative grid size-11 shrink-0 place-items-center p-0 ${count ? 'text-success' : 'text-info'}`}
          >
            <Icon size={18} aria-hidden="true" />
            {count ? (
              <span
                aria-hidden="true"
                className="bg-success-soft absolute end-0 top-0 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[0.6875rem] font-semibold tabular-nums"
              >
                {count > 99 ? '99+' : count}
              </span>
            ) : null}
          </Dropdown.Trigger>
          <Dropdown.Popover placement={placement} className="w-72 max-w-[calc(100vw-1rem)]">
            <Dropdown.Menu aria-label="Analysis notifications" className="max-h-[60dvh] overflow-y-auto">
              {entries.map(({ run, title }) => {
                const context = [run.characterName, run.targetName].filter(Boolean).join(' · ')
                return (
                  <Dropdown.Item
                    key={run.id}
                    id={run.id}
                    textValue={context ? `${title} · ${context}` : title}
                    onAction={() => void navigate({
                      to: '/dashboard/analysis/runs/$runId',
                      params: { runId: run.id },
                    })}
                  >
                    <span className="min-w-0 wrap-anywhere">
                      <span className="block font-medium">{title}</span>
                      {context ? <span className="text-default-500 block text-xs">{context}</span> : null}
                    </span>
                  </Dropdown.Item>
                )
              })}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : null}
    </>
  )
}
