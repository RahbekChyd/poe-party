import { useId, useRef, useState } from 'react'
import { Button } from '@heroui/react/button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { supabase } from '../../lib/supabase'

type DiscordStatus = 'unavailable' | 'ready' | 'posted' | 'uncertain' | 'rejected'

async function discordAction(listingId: string, action: 'status' | 'post') {
  const { data, error } = await supabase.functions.invoke<{ status: DiscordStatus }>('poe-party-finder-discord', {
    body: { listing_id: listingId, action },
  })
  if (error) throw error
  return data?.status ?? 'unavailable'
}

export function FinderDiscordPost({ listingId }: { listingId: string }) {
  const { data: user } = useCurrentUser()
  const queryClient = useQueryClient()
  const queryKey = ['party-finder', 'discord', user?.id, listingId] as const
  const status = useQuery({
    queryKey,
    enabled: !!user,
    staleTime: 15_000,
    retry: false,
    queryFn: () => discordAction(listingId, 'status'),
  })
  const post = useMutation({
    mutationFn: () => discordAction(listingId, 'post'),
    onSuccess: result => queryClient.setQueryData(queryKey, result),
    onSettled: () => queryClient.invalidateQueries({ queryKey, exact: true }),
  })
  const [confirming, setConfirming] = useState(false)
  const prompt = useId()
  const trigger = useRef<HTMLButtonElement>(null)

  if (!status.data || status.data === 'unavailable') return null

  if (status.data === 'posted') return <p role="status" className="text-sm text-success">Posted to Discord.</p>
  if (status.data === 'uncertain') return <p role="status" className="text-sm text-default-600">
    Check the recruiting channel to confirm whether this listing posted.
  </p>
  if (status.data === 'rejected') return <p role="status" className="text-sm text-danger">
    Discord declined the post. You can still copy the recruiting post.
  </p>

  function closeConfirmation() {
    setConfirming(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  return <div className="space-y-2">
    {confirming ? (
      <div className="space-y-2 rounded-lg border border-divider bg-surface p-3" role="group" aria-labelledby={prompt}>
        <p id={prompt} className="text-sm">Post this public listing to the PoE Party recruiting channel?</p>
        <div className="flex flex-wrap gap-2">
          <Button autoFocus className="min-h-11" variant="primary" isDisabled={post.isPending}
            onPress={() => post.mutate(undefined, { onSuccess: closeConfirmation })}>
            {post.isPending ? 'Posting…' : 'Confirm Discord post'}
          </Button>
          <Button className="min-h-11" variant="tertiary" isDisabled={post.isPending} onPress={closeConfirmation}>Cancel</Button>
        </div>
      </div>
    ) : <Button ref={trigger} className="min-h-11" variant="secondary" onPress={() => {
      post.reset()
      setConfirming(true)
    }}>Post to Discord</Button>}
    {post.isError && <p role="alert" className="text-sm text-danger">The post could not be confirmed. Check the recruiting channel before trying again.</p>}
  </div>
}
