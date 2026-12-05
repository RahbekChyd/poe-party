interface ReadableLogHandle extends FileSystemFileHandle {
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>
}

const fileWindow = window as Window & {
  showOpenFilePicker?: (options: { id: string }) => Promise<ReadableLogHandle[]>
}

export const supportsRememberedLogFile = typeof fileWindow.showOpenFilePicker === 'function'

function logHandleStore<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('poe-party-local-log', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result
      const transaction = database.transaction('files', mode)
      const request = operation(transaction.objectStore('files'))
      transaction.oncomplete = () => {
        database.close()
        resolve(request.result)
      }
      transaction.onabort = () => {
        database.close()
        reject(transaction.error)
      }
    }
  })
}

export function getRememberedLogFile(userId: string): Promise<ReadableLogHandle | undefined> {
  return logHandleStore('readonly', (store) => store.get(userId))
}

export async function selectRememberedLogFile(userId: string) {
  const [handle] = await fileWindow.showOpenFilePicker!({ id: 'poe-party-client-log' })
  if (!handle) return null
  const file = await handle.getFile()
  await logHandleStore('readwrite', (store) => store.put(handle, userId))
  return { handle, file }
}

export function forgetLogFile(userId: string) {
  return logHandleStore('readwrite', (store) => store.delete(userId))
}
