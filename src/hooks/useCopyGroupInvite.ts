import { useEffect, useState } from 'react'

export function useCopyGroupInvite() {
  const [inviteFeedback, setInviteFeedback] = useState('')

  useEffect(() => {
    if (!inviteFeedback) return
    const timeout = window.setTimeout(() => setInviteFeedback(''), 5000)
    return () => window.clearTimeout(timeout)
  }, [inviteFeedback])

  async function copyInvite(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setInviteFeedback('Invite code copied')
    } catch {
      setInviteFeedback('Couldn’t copy the invite code')
    }
  }

  return { copyInvite, inviteFeedback }
}
