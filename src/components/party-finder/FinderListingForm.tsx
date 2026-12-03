import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@heroui/react/button'
import { Switch } from '@heroui/react/switch'
import { Check, Plus, X } from 'lucide-react'
import { FieldInput, FieldTextArea, ListBox, SelectField } from '../ui/heroui-native'
import {
  finderDays,
  finderLanguages,
  finderRegions,
  finderRoles,
  finderTimeOptions,
  formatFinderRoles,
  formatFinderTimeZone,
  initialFinderListingDetails,
  retiredFinderRoles,
  type FinderListingDetails,
  type FinderPlayTime,
} from './finderListingDetails'
import type { FinderListing } from './usePartyFinder'

const intlWithZones = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] }
const daylightZones = intlWithZones.supportedValuesOf?.('timeZone') ?? [
  'America/Los_Angeles', 'America/New_York', 'America/Sao_Paulo',
  'Europe/London', 'Europe/Paris', 'Africa/Johannesburg',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney',
]

const maxOpenRoles = 8
const maxTimeRanges = 4
type PlayTimeDraft = Omit<FinderPlayTime, 'days'> & { id: number; day: number }
type ErrorField = 'title' | 'roles' | 'play-times' | 'region' | 'language' | 'other'
type FormError = { field: ErrorField; message: string }

function ChoiceField({ label, value, options, onChange, isInvalid, placeholder }: {
  label: string
  value: string
  options: { id: string; label: string }[]
  onChange: (value: string) => void
  isInvalid?: boolean
  placeholder?: string
}) {
  return (
    <SelectField
      className="[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
      label={label}
      placeholder={placeholder ?? `Choose ${label.toLowerCase()}`}
      selectedKey={value || null}
      isInvalid={isInvalid}
      onSelectionChange={(key) => { if (typeof key === 'string') onChange(key) }}
      popoverClassName="!max-h-64 overflow-y-auto overscroll-contain"
    >
      {options.map(option => (
        <ListBox.Item id={option.id} key={option.id} textValue={option.label}>
          <span className="wrap-anywhere">{option.label}</span>
          <ListBox.ItemIndicator />
        </ListBox.Item>
      ))}
    </SelectField>
  )
}

const timeChoices = finderTimeOptions.map(time => ({ id: time, label: time }))

function isCompleteTimeRange({ start, end }: PlayTimeDraft) {
  return Boolean(start && end && start !== end)
}

function groupTimeRanges(playTimes: PlayTimeDraft[]) {
  const grouped = new Map<string, FinderPlayTime>()
  for (const { day, start, end } of playTimes) {
    const key = `${start}-${end}`
    const range = grouped.get(key)
    if (!range) grouped.set(key, { days: [day], start, end })
    else if (!range.days.includes(day)) range.days.push(day)
  }
  return [...grouped.values()].map(range => ({
    ...range,
    days: range.days.sort((a, b) => a - b),
  }))
}

function PlayTimeSlot({ window, number, onChange, onRemove, children }: {
  window: PlayTimeDraft
  number?: number
  onChange: (value: PlayTimeDraft) => void
  onRemove?: () => void
  children?: ReactNode
}) {
  return (
    <div
      className="min-w-0 space-y-1"
      role={number === undefined ? undefined : 'group'}
      aria-label={number === undefined ? undefined : `Time slot ${number}`}
      data-finder-time-slot={window.id}
    >
      {number !== undefined && <p className="text-sm font-medium">Time slot {number}</p>}
      <div className="grid grid-cols-2 gap-3">
        <ChoiceField label="Start time" value={window.start} options={timeChoices} placeholder="Select"
          onChange={start => onChange({ ...window, start })} />
        <ChoiceField label="End time" value={window.end} options={timeChoices} placeholder="Select"
          onChange={end => onChange({ ...window, end })} />
      </div>
      {window.start && window.end && window.end < window.start && (
        <p className="text-sm text-default-600">Ends the next day.</p>
      )}
      {onRemove && (
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          {children}
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            onPress={onRemove}
            aria-label={number === undefined ? 'Remove time slot' : `Remove time slot ${number}`}
            className="ml-auto min-h-11"
          >
            Remove
          </Button>
        </div>
      )}
    </div>
  )
}

export function FinderListingForm({ listing, isPrivate, isPending, submitLabel, onSubmit, children }: {
  listing: FinderListing | null
  isPrivate: boolean
  isPending: boolean
  submitLabel: string
  onSubmit: (title: string, details: FinderListingDetails) => void
  children?: ReactNode
}) {
  const [initial] = useState(() => initialFinderListingDetails(listing))
  const [title, setTitle] = useState(listing?.title ?? '')
  const [roles, setRoles] = useState(initial.roles)
  const [region, setRegion] = useState(initial.region)
  const [languages, setLanguages] = useState(initial.languages)
  const [other, setOther] = useState(initial.other)
  const [timeZone, setTimeZone] = useState(initial.time_zone)
  const [flexible, setFlexible] = useState(initial.play_times.length === 0)
  const [playTimes, setPlayTimes] = useState<PlayTimeDraft[]>(() =>
    initial.play_times
      .flatMap(({ days, start, end }) => days.map(day => ({ day, start, end })))
      .map((window, id) => ({ ...window, id })),
  )
  const [activeDay, setActiveDay] = useState(() =>
    finderDays.find(day => playTimes.some(window => window.day === day.id)) ?? finderDays[0],
  )
  const nextWindowId = useRef(playTimes.length)
  const formRef = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<FormError>()
  const [timeZoneOptions] = useState(() =>
    [...new Set(['UTC', initial.time_zone, ...daylightZones])]
      .map(zone => ({ id: zone, label: formatFinderTimeZone(zone) })),
  )
  const previousRoles = retiredFinderRoles.filter(role => roles.includes(role.id))
  const selectedRoles = roles.filter(id => finderRoles.some(role => role.id === id))
  const activeWindows = playTimes.filter(window => window.day === activeDay.id)
  const configuredDays = new Set(playTimes.filter(isCompleteTimeRange).map(window => window.day))
  const blankWindow = { id: -activeDay.id, day: activeDay.id, start: '', end: '' }
  const visibleWindows = activeWindows.length ? activeWindows : [blankWindow]
  const canAddTimeSlot = activeWindows.length > 0 && activeWindows.length < maxTimeRanges

  function reportError(form: HTMLFormElement, field: ErrorField, message: string) {
    setError({ field, message })
    const target = form.querySelector<HTMLElement>(`[data-finder-field="${field}"]`)
    const control = field === 'region' || field === 'language' || field === 'roles'
      ? target?.querySelector('button')
      : target
    control?.focus()
  }

  function focusTimeSlot(id: number) {
    requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLButtonElement>(`[data-finder-time-slot="${id}"] button`)?.focus()
    })
  }

  function updatePlayTimes(next: PlayTimeDraft[]) {
    setPlayTimes(next)
    if (error?.field === 'play-times' && next.every(isCompleteTimeRange) && groupTimeRanges(next).length <= maxTimeRanges) {
      setError(undefined)
    }
  }

  function updateTimeSlot(updated: PlayTimeDraft) {
    updatePlayTimes(playTimes.some(window => window.id === updated.id)
      ? playTimes.map(window => window.id === updated.id ? updated : window)
      : [...playTimes, updated])
  }

  function addTimeSlot() {
    const window = { ...blankWindow, id: nextWindowId.current++ }
    updatePlayTimes([...playTimes, window])
    focusTimeSlot(window.id)
  }

  function removeTimeSlot(id: number) {
    const index = activeWindows.findIndex(window => window.id === id)
    const next = activeWindows[index + 1] ?? activeWindows[index - 1]
    updatePlayTimes(playTimes.filter(window => window.id !== id))
    focusTimeSlot(next?.id ?? blankWindow.id)
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const trimmedTitle = title.trim()
    if (!trimmedTitle || [...trimmedTitle].length > 70) {
      return reportError(form, 'title', 'Enter a listing name of up to 70 characters.')
    }
    if (!roles.length) return reportError(form, 'roles', 'Choose at least one role.')
    if (roles.length > maxOpenRoles) return reportError(form, 'roles', 'Choose up to eight roles.')
    if (!flexible && !playTimes.length) {
      return reportError(form, 'play-times', 'Set hours for at least one weekday or turn on Flexible.')
    }
    const schedule = flexible ? [] : playTimes
    const unfinished = schedule.find(window => !isCompleteTimeRange(window))
    if (unfinished) {
      setActiveDay(finderDays.find(day => day.id === unfinished.day) ?? finderDays[0])
      return reportError(form, 'play-times', 'Choose different start and end times for each time slot.')
    }
    const timeRanges = groupTimeRanges(schedule)
    if (timeRanges.length > maxTimeRanges) {
      return reportError(form, 'play-times', 'Use up to four different time ranges across the week.')
    }
    if (!region) return reportError(form, 'region', 'Choose a region.')
    if (!languages.length || languages.length > 6) {
      return reportError(form, 'language', 'Choose between one and six languages.')
    }
    if ([...other.trim()].length > 1000) {
      return reportError(form, 'other', 'Keep Other to 1,000 characters or fewer.')
    }

    setError(undefined)
    onSubmit(trimmedTitle, {
      roles,
      play_times: timeRanges,
      time_zone: timeRanges.length ? timeZone : 'UTC',
      region,
      languages,
      other: other.trim(),
    })
  }

  function fieldError(field: ErrorField) {
    return error?.field === field ? (
      <p className="text-sm text-danger" role="alert">{error.message}</p>
    ) : null
  }

  return (
    <form ref={formRef} className="mt-4 space-y-5" onSubmit={publish}>
      <fieldset className="min-w-0 space-y-5" disabled={isPending}>
        <FieldInput
          label={isPrivate ? 'Listing name' : 'Public listing name'}
          name="title"
          value={title}
          required
          isInvalid={error?.field === 'title'}
          errorMessage={error?.field === 'title' ? error.message : undefined}
          data-finder-field="title"
          onValueChange={setTitle}
        />
        <div className="min-w-0 space-y-2" data-finder-field="roles">
          <SelectField
            className="[&_[data-slot=select-trigger]]:h-auto [&_[data-slot=select-trigger]]:py-2 [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:wrap-anywhere [&_[data-slot=select-value]]:whitespace-normal"
            label="Open roles"
            placeholder="Choose roles"
            description="Choose up to eight roles."
            selectionMode="multiple"
            value={selectedRoles}
            valueContent={selectedRoles.length ? formatFinderRoles(selectedRoles) : undefined}
            isInvalid={error?.field === 'roles'}
            onChange={(value) => {
              const picked = Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : []
              setRoles(current => [
                ...current.filter(id => !selectedRoles.includes(id) || picked.includes(id)),
                ...picked.filter(id => !current.includes(id)),
              ])
            }}
            disabledKeys={roles.length >= maxOpenRoles
              ? finderRoles.filter(role => !roles.includes(role.id)).map(role => role.id)
              : undefined}
            popoverClassName="!max-h-64 overflow-y-auto overscroll-contain"
          >
            {finderRoles.map(role => (
              <ListBox.Item id={role.id} key={role.id} textValue={role.label}>
                {role.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </SelectField>
          {!!previousRoles.length && (
            <div className="flex flex-wrap items-center gap-x-2">
              <p className="text-sm text-default-600">Previously selected</p>
              {previousRoles.map(role => (
                <Button
                  type="button"
                  key={role.id}
                  variant="tertiary"
                  size="sm"
                  className="min-h-11"
                  aria-label={`Remove ${role.label}`}
                  onPress={() => {
                    setRoles(current => current.filter(id => id !== role.id))
                    formRef.current?.querySelector<HTMLButtonElement>('[data-finder-field="roles"] button')?.focus()
                  }}
                >
                  {role.label} <X size={14} aria-hidden />
                </Button>
              ))}
            </div>
          )}
          {fieldError('roles')}
        </div>
        <fieldset
          className="min-w-0 space-y-3 rounded-lg border border-divider px-3 pt-1 pb-3 sm:px-4"
          data-finder-field="play-times"
          tabIndex={-1}
        >
          <legend className="px-1 text-base font-semibold">Play times</legend>
          <Switch
            className="min-h-11"
            isSelected={flexible}
            isDisabled={isPending}
            onChange={(isFlexible) => {
              setFlexible(isFlexible)
              if (isFlexible && error?.field === 'play-times') setError(undefined)
            }}
          >
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="text-sm font-medium">Flexible</span>
          </Switch>
          {!flexible && (
            <>
              <div className="grid grid-cols-1 items-end gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(11rem,15rem)]">
                <fieldset className="min-w-0 space-y-1">
                  <legend className="text-sm font-medium">Weekdays</legend>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                    {finderDays.map(day => {
                      const configured = configuredDays.has(day.id)
                      return (
                        <button
                          type="button"
                          key={day.id}
                          className="relative min-h-11 cursor-pointer rounded-md border border-control bg-surface px-1 text-sm hover:bg-default-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-default disabled:opacity-50 aria-pressed:border-selected aria-pressed:bg-selected aria-pressed:font-semibold aria-pressed:text-highlight"
                          aria-label={configured ? `${day.name}, configured` : day.name}
                          aria-pressed={day.id === activeDay.id}
                          onClick={() => setActiveDay(day)}
                        >
                          {day.short}
                          {configured && (
                            <Check size={12} aria-hidden className="absolute top-0.5 right-0.5 text-highlight" />
                          )}
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
                <ChoiceField label="Time zone" value={timeZone} options={timeZoneOptions} onChange={setTimeZone} />
              </div>
              <div className="border-t border-divider pt-3">
                <fieldset className="min-w-0 space-y-3">
                  <legend className="mb-2 text-sm font-semibold">{activeDay.name}</legend>
                  {visibleWindows.map((window, index) => (
                    <PlayTimeSlot
                      key={window.id}
                      window={window}
                      number={visibleWindows.length > 1 ? index + 1 : undefined}
                      onChange={updateTimeSlot}
                      onRemove={activeWindows.length ? () => removeTimeSlot(window.id) : undefined}
                    >
                      {canAddTimeSlot && index === visibleWindows.length - 1 && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="min-h-11"
                          isDisabled={!activeWindows.every(isCompleteTimeRange)}
                          onPress={addTimeSlot}
                        >
                          <Plus size={16} aria-hidden /> Add time slot
                        </Button>
                      )}
                    </PlayTimeSlot>
                  ))}
                </fieldset>
              </div>
            </>
          )}
          {fieldError('play-times')}
        </fieldset>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0" data-finder-field="region" tabIndex={-1}>
            <ChoiceField label="Region" value={region} options={finderRegions} onChange={setRegion}
              isInvalid={error?.field === 'region'} />
            {fieldError('region')}
          </div>
          <div className="min-w-0" data-finder-field="language" tabIndex={-1}>
            <SelectField
              className="[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
              label="Language"
              placeholder="Choose languages"
              description={languages.includes('other') ? 'Name the language in Other.' : undefined}
              selectionMode="multiple"
              value={languages}
              isInvalid={error?.field === 'language'}
              onChange={(value) => {
                if (Array.isArray(value)) setLanguages(value.filter((key): key is string => typeof key === 'string'))
              }}
              disabledKeys={languages.length >= 6
                ? finderLanguages.filter(({ id }) => !languages.includes(id)).map(({ id }) => id)
                : undefined}
              popoverClassName="!max-h-64 overflow-y-auto overscroll-contain"
            >
              {finderLanguages.map(option => (
                <ListBox.Item id={option.id} key={option.id} textValue={option.label}>
                  {option.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </SelectField>
            {fieldError('language')}
          </div>
        </div>
        <FieldTextArea
          label="Other"
          name="other"
          minRows={4}
          placeholder="Farming plans, preferred tier, loot split, or anything else players should know."
          value={other}
          onValueChange={setOther}
          description={other ? `${[...other.trim()].length} / 1,000 characters` : undefined}
          isInvalid={error?.field === 'other'}
          errorMessage={error?.field === 'other' ? error.message : undefined}
          data-finder-field="other"
        />
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" isPending={isPending}>{submitLabel}</Button>
        {children}
      </div>
    </form>
  )
}
