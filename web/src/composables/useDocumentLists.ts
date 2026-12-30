import { onMounted, readonly, shallowRef } from 'vue'
import { fetchDocuments, fetchRevisions, type PublishedDocument, type RevisionSummary } from '../services/documents.ts'
import { useAction } from './useAction.ts'

/** Versions en cours ou passées, et documents publiés ou archivés. */
export function useDocumentLists() {
  const revisions = shallowRef<RevisionSummary[]>([])
  const documents = shallowRef<PublishedDocument[]>([])
  const loaded = shallowRef(false)
  const { errorCode, run } = useAction()

  const reload = () => run(async () => {
    [revisions.value, documents.value] = await Promise.all([fetchRevisions(), fetchDocuments()])
    loaded.value = true
  })
  onMounted(reload)
  return {
    revisions: readonly(revisions) as Readonly<typeof revisions>, documents: readonly(documents) as Readonly<typeof documents>,
    loaded: readonly(loaded), errorCode, reload,
  }
}
