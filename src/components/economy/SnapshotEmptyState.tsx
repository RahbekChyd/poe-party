import { Card } from '@heroui/react/card'
import { Link } from '@tanstack/react-router'
import { Package } from 'lucide-react'

export function SnapshotEmptyState({ message }: { message: string }) {
  return (
    <Card className="p-0">
      <Card.Content className="flex flex-col items-center gap-3 p-6 text-center sm:p-8">
        <Package size={28} className="text-default-400" aria-hidden="true" />
        <p className="text-foreground text-sm font-medium">{message}</p>
        <p className="text-default-500 text-sm">Take a new snapshot to see the current stash.</p>
        <Link to="/dashboard/economy" className="button button--outline min-h-11">
          Go to Economy
        </Link>
      </Card.Content>
    </Card>
  )
}
