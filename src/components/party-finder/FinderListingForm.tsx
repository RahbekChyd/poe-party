import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@heroui/react/button'
import { Check, Plus } from 'lucide-react'
import { FieldInput, FieldTextArea, ListBox, NativeCheckbox, SelectField } from '../ui/heroui-native'
import {
  finderDays,
  finderLanguages,
  finderRegions,
  finderRoleGroups,
  finderTimeOptions,
  formatFinderTimeZone,
  initialFinderListingDetails,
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

type PlayTimeDraft = FinderPlayTime & { id: number }
type ErrorField = 'title' | 'roles' | 'play-times' | 'region' | 'language' | 'other'
type FormError = { field: ErrorField; message: string }

function ChoiceField({ label, value, options, onChange, isInvalid }: {
  label: string
  value: string
  options: { id: string; label: string }[]
  onChange: (value: string) => void
  isInvalid?: boolean
}) {
  return (
    <SelectField
      className="[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
      label={label}
      placeholder={`Choose ${label.toLowerCase()}`}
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

function PlayTimeEditor({ window, number, onChange, onRemove }: {
  window: PlayTimeDraft
  number: number
  onChange: (value: PlayTimeDraft) => void
  onRemove: () => void
}) {
  return (
    <fieldset
      className="min-w-0 space-y-3 rounded-lg border border-divider px-3 pb-3 sm:px-4"
      data-finder-time-slot={window.id}
    >
      <legend className="px-1 text-sm font-medium">{`Time slot ${number}`}</legend>
      <fieldset className="min-w-0 space-y-1">
        <legend className="text-sm font-medium">Days</legend>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
          {finderDays.map(day => (
            <label
              key={day.id}
              className="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-md border border-control bg-surface px-1 text-sm has-checked:border-selected has-checked:bg-selected has-checked:text-highlight has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
            >
              <input
                type="checkbox"
                className="sr-only"
                aria-label={day.name}
                checked={window.days.includes(day.id)}
                onChange={(event) => onChange({
                  ...window,
                  days: event.target.checked
                    ? [...window.days, day.id].sort((a, b) => a - b)
                    : window.days.filter(value => value !== day.id),
                })}
              />
              {window.days.includes(day.id) && <Check size={12} aria-hidden className="shrink-0" />}
              {day.short}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <ChoiceField label="Start time" value={window.start} options={timeChoices}
          onChange={start => onChange({ ...window, start })} />
        <ChoiceField label="End time" value={window.end} options={timeChoices}
          onChange={end => onChange({ ...window, end })} />
      </div>
      {window.start && window.end && window.end < window.start && (
        <p className="text-sm text-default-600">Ends the next day.</p>
      )}
      <Button type="button" variant="tertiary" size="sm" onPress={onRemove}
        aria-label={`Remove time slot ${number}`} className="min-h-11">
        Remove time slot
      </Button>
    </fieldset>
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
  const [playTimes, setPlayTimes] = useState<PlayTimeDraft[]>(() =>
    initial.play_times.map((window, id) => ({ ...window, id })),
  )
  const nextWindowId = useRef(playTimes.length)
  const formRef = useRef<HTMLFormElement>(null)
  const addTimeSlotRef = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState<FormError>()
  const formId = useId()
  const timeZoneOptions = [...new Set(['UTC', initial.time_zone, ...daylightZones])]
    .map(zone => ({ id: zone, label: formatFinderTimeZone(zone) }))

  function reportError(form: HTMLFormElement, field: ErrorField, message: string) {
    setError({ field, message })
    const target = form.querySelector<HTMLElement>(`[data-finder-field="${field}"]`)
    const control = field === 'region' || field === 'language' ? target?.querySelector('button') : target
    control?.focus()
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const trimmedTitle = title.trim()
    if (!trimmedTitle || [...trimmedTitle].length > 70) {
      return reportError(form, 'title', 'Enter a listing name of up to 70 characters.')
    }
    if (!roles.length) return reportError(form, 'roles', 'Choose at least one role.')
    if (playTimes.some(window => !window.days.length || !window.start || !window.end || window.start === window.end)) {
      return reportError(form, 'play-times', 'Choose days and different start and end times for each time slot.')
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
      play_times: playTimes.map(({ days, start, end }) => ({ days, start, end })),
      time_zone: playTimes.length ? timeZone : 'UTC',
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
        <fieldset className="min-w-0 space-y-3" data-finder-field="roles" tabIndex={-1}>
          <legend className="text-base font-semibold">Open roles</legend>
          <p className="text-sm text-default-600">Choose up to eight roles.</p>
          {finderRoleGroups.map(group => (
            <fieldset key={group.label} className="min-w-0 space-y-1">
              <legend className="text-sm text-default-600">{group.label}</legend>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 lg:grid-cols-4">
                {group.options.map(role => (
                  <NativeCheckbox
                    id={`${formId}-${role.id}`}
                    key={role.id}
                    className="min-h-11 min-w-0"
                    isSelected={roles.includes(role.id)}
                    isDisabled={!roles.includes(role.id) && roles.length === 8}
                    onChange={(checked) => setRoles(current => checked
                      ? [...current, role.id]
                      : current.filter(value => value !== role.id))}
                  >
                    {role.label}
                  </NativeCheckbox>
                ))}
              </div>
            </fieldset>
          ))}
          {fieldError('roles')}
        </fieldset>
        <fieldset className="min-w-0 space-y-3" data-finder-field="play-times" tabIndex={-1}>
          <legend className="text-base font-semibold">Play times</legend>
          {!playTimes.length && <p className="text-sm text-default-600">Flexible</p>}
          {playTimes.map((window, index) => (
            <PlayTimeEditor
              key={window.id}
              window={window}
              number={index + 1}
              onChange={updated => setPlayTimes(current =>
                current.map(value => value.id === window.id ? updated : value))}
              onRemove={() => {
                setPlayTimes(current => current.filter(value => value.id !== window.id))
                requestAnimationFrame(() => addTimeSlotRef.current?.focus())
              }}
            />
          ))}
          {!!playTimes.length && (
            <ChoiceField label="Time zone" value={timeZone} options={timeZoneOptions} onChange={setTimeZone} />
          )}
          {fieldError('play-times')}
          <Button ref={addTimeSlotRef} type="button" variant="secondary" className="min-h-11"
            isDisabled={playTimes.length === 4}
            onPress={() => {
              const window = { id: nextWindowId.current++, days: [], start: '', end: '' }
              setPlayTimes(current => [...current, window])
              requestAnimationFrame(() => {
                formRef.current?.querySelector<HTMLInputElement>(
                  `[data-finder-time-slot="${window.id}"] input`,
                )?.focus()
              })
            }}>
            <Plus size={16} aria-hidden /> Add time slot
          </Button>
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
