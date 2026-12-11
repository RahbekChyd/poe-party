import { useState } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@heroui/react/button'
import { Header } from '@heroui/react/header'
import { Modal } from '@heroui/react/modal'
import { Spinner } from '@heroui/react/spinner'
import { useCreateGroup } from '../../hooks/useGroups'
import { getPermanentPoeLeagueOptions, usePoeLeagues, type PoeLeagueOption } from '../../hooks/usePoeLeagues'
import { CharacterPickerStep } from './CharacterPickerStep'
import { POE_GAME_OPTIONS } from '../../lib/poe-game'
import { FieldInput, FieldTextArea, ListBox, SelectField } from '../ui/heroui-native'
const schema = z.object({
  name: z.string().min(1, 'Party name is required').max(64, 'Name must be 64 characters or less'),
  game: z.enum(['poe1', 'poe2']),
  league: z.string().trim().min(1, 'League is required').max(120, 'League name must be 120 characters or less'),
  description: z.string().max(256, 'Description must be 256 characters or less').optional(),
})

type FormValues = z.infer<typeof schema>
const OTHER_LEAGUE_KEY = '__other_league__'

interface LeagueSection {
  title: string
  items: PoeLeagueOption[]
}

interface CreateGroupModalProps {
  isOpen: boolean
  onClose: () => void
}

export function CreateGroupModal({ isOpen, onClose }: CreateGroupModalProps) {
  const createGroup = useCreateGroup()
  const [createdGroupId, setCreatedGroupId] = useState<string | null>(null)
  const [isCustomLeague, setIsCustomLeague] = useState(false)
  const {
    register,
    handleSubmit,
    reset,
    resetField,
    control,
    watch,
    setValue,
    clearErrors,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      game: 'poe1',
      league: '',
    },
  })
  const selectedGame = watch('game')
  const {
    data: fetchedLeagues,
    isLoading: leaguesLoading,
  } = usePoeLeagues(selectedGame)
  const leagues = fetchedLeagues ?? getPermanentPoeLeagueOptions(selectedGame)

  const handleClose = () => {
    reset()
    createGroup.reset()
    setCreatedGroupId(null)
    setIsCustomLeague(false)
    onClose()
  }

  const onSubmit = (values: FormValues) => {
    if (createGroup.isPending) return
    createGroup.mutate(values, { onSuccess: (group) => setCreatedGroupId(group.id) })
  }

  const leagueSections: LeagueSection[] = [
    { title: 'Current', items: leagues.filter((league) => league.group === 'current') },
    { title: 'Previous', items: leagues.filter((league) => league.group === 'recent') },
    { title: 'Permanent', items: leagues.filter((league) => league.group === 'permanent') },
  ].filter((section) => section.items.length > 0)

  return (
    <>
      <Modal.Backdrop
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) handleClose()
        }}
        isDismissable={!createdGroupId && !createGroup.isPending}
        isKeyboardDismissDisabled={!!createdGroupId || createGroup.isPending}
      >
        <Modal.Container>
          <Modal.Dialog className="max-h-[calc(100dvh-2rem)] overflow-hidden">
            {createdGroupId ? (
              <CharacterPickerStep
                groupId={createdGroupId}
                completion="created"
                partyName={createGroup.data?.name}
                onDone={handleClose}
              />
            ) : (
              <form className="flex min-h-0 flex-col" onSubmit={handleSubmit(onSubmit)}>
                <Modal.Header>
                  <Modal.Heading>Create a party</Modal.Heading>
                  <p className="text-default-500 text-sm">Start on your own and invite teammates whenever you’re ready.</p>
                </Modal.Header>
                <Modal.Body className="min-h-0 gap-4 overflow-y-auto">
                  <FieldInput
                    label="Party name"
                    placeholder="The Exiles"
                    isInvalid={!!errors.name}
                    errorMessage={errors.name?.message}
                    {...register('name')}
                  />

                  <Controller
                    name="game"
                    control={control}
                    render={({ field: { value, onChange, onBlur } }) => (
                      <SelectField
                        label="Game"
                        selectedKey={value}
                        onSelectionChange={(key) => {
                          if (key !== 'poe1' && key !== 'poe2') return
                          onChange(key)
                          resetField('league')
                          setIsCustomLeague(false)
                        }}
                        onBlur={onBlur}
                        isInvalid={!!errors.game}
                        errorMessage={errors.game?.message}
                      >
                        {POE_GAME_OPTIONS.map((game) => (
                          <ListBox.Item key={game.id} id={game.id} textValue={game.label}>
                            {game.label}
                          </ListBox.Item>
                        ))}
                      </SelectField>
                    )}
                  />

                  <Controller
                    name="league"
                    control={control}
                    render={({ field: { value, onChange, onBlur, ref } }) => (
                      <>
                        <SelectField
                          label="League"
                          selectedKey={isCustomLeague ? OTHER_LEAGUE_KEY : value || null}
                          onSelectionChange={(key) => {
                            if (typeof key !== 'string') return
                            const custom = key === OTHER_LEAGUE_KEY
                            setIsCustomLeague(custom)
                            setValue('league', custom ? '' : key, {
                              shouldDirty: true,
                              shouldTouch: true,
                            })
                            clearErrors('league')
                          }}
                          onBlur={onBlur}
                          isDisabled={leaguesLoading}
                          isInvalid={!isCustomLeague && !!errors.league}
                          errorMessage={isCustomLeague ? undefined : errors.league?.message}
                          popoverClassName="!max-h-64 overflow-y-auto overscroll-contain"
                          popoverProps={{ shouldFlip: false }}
                        >
                          {leagueSections.map((section) => (
                            <ListBox.Section key={section.title}>
                              <Header>{section.title}</Header>
                              {section.items.map((league) => (
                                <ListBox.Item
                                  key={league.id}
                                  id={league.id}
                                  textValue={league.label}
                                >
                                  {league.label}
                                </ListBox.Item>
                              ))}
                            </ListBox.Section>
                          ))}
                          <ListBox.Item id={OTHER_LEAGUE_KEY} textValue="Other league…">
                            Other league…
                          </ListBox.Item>
                        </SelectField>
                        {isCustomLeague && (
                          <FieldInput
                            ref={ref}
                            label="League name"
                            placeholder="Enter the exact league name"
                            value={value}
                            onValueChange={onChange}
                            onBlur={onBlur}
                            isInvalid={!!errors.league}
                            errorMessage={errors.league?.message}
                          />
                        )}
                      </>
                    )}
                  />

                  <FieldTextArea
                    label="Description"
                    placeholder="What is your party about?"
                    isInvalid={!!errors.description}
                    errorMessage={errors.description?.message}
                    {...register('description')}
                  />
                  {createGroup.error && (
                    <p role="alert" className="text-danger text-sm">
                      Couldn’t create the party. Try again.
                    </p>
                  )}
                </Modal.Body>
                <Modal.Footer>
                  <Button variant="tertiary" onPress={handleClose} isDisabled={createGroup.isPending}>
                    Cancel
                  </Button>
                  <p role="status" className="sr-only">{createGroup.isPending ? 'Creating party…' : ''}</p>
                  <Button type="submit" isDisabled={createGroup.isPending}>
                    {createGroup.isPending && <Spinner color="current" size="sm" aria-hidden="true" />}
                    Create a party
                  </Button>
                </Modal.Footer>
              </form>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  )
}
