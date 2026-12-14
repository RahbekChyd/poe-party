import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@heroui/react/button'
import { X } from 'lucide-react'
import type { PoeGame } from '../../lib/poe-game'
import { FieldInput, FieldTextArea, ListBox, SelectField } from '../ui/heroui-native'
import {
  finderLanguages,
  finderRegions,
  finderRoleOptions,
  formatFinderRoles,
  initialFinderListingDetails,
  retiredFinderRoles,
  type FinderListingDetails,
} from './finderListingDetails'
import type { FinderListing } from './usePartyFinder'

const maxOpenRoles = 8
type ErrorField = 'title' | 'roles' | 'region' | 'language' | 'other'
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

export function FinderListingForm({ game, listing, isPrivate, isPending, submitLabel, onSubmit, children }: {
  game: PoeGame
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
  const formRef = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<FormError>()
  const availableRoles = finderRoleOptions(game)
  const previousRoles = game === 'poe1' ? retiredFinderRoles.filter(role => roles.includes(role.id)) : []
  const selectedRoles = roles.filter(id => availableRoles.some(role => role.id === id))

  function reportError(form: HTMLFormElement, field: ErrorField, message: string) {
    setError({ field, message })
    const target = form.querySelector<HTMLElement>(`[data-finder-field="${field}"]`)
    const control = field === 'region' || field === 'language' || field === 'roles'
      ? target?.querySelector('button')
      : target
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
    if (roles.length > maxOpenRoles) return reportError(form, 'roles', 'Choose up to eight roles.')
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
      play_times: initial.play_times,
      time_zone: initial.time_zone,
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
              ? availableRoles.filter(role => !roles.includes(role.id)).map(role => role.id)
              : undefined}
            popoverClassName="!max-h-64 overflow-y-auto overscroll-contain"
          >
            {availableRoles.map(role => (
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
        <Button type="submit" className="min-h-11" isDisabled={isPending}>{isPending ? 'Saving listing…' : submitLabel}</Button>
        {children}
      </div>
    </form>
  )
}
