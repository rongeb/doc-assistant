<script setup lang="ts">
import { computed, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import CategoryRow from '../components/CategoryRow.vue'
import DeleteCategoryDialog from '../components/DeleteCategoryDialog.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import { useCategories } from '../composables/useCategories.ts'
import type { Category } from '../services/categories.ts'

const { t } = useI18n()
const { categories, pending, errorCode, create, rename, remove } = useCategories()
const name = shallowRef('')
const deleting = shallowRef<Category | null>(null)
const others = computed(() => categories.value.filter((c) => c.id !== deleting.value?.id))
watchEffect(() => { document.title = t('categories.title') })

async function add() {
  if (await create(name.value.trim())) name.value = ''
}
async function confirmDeletion(moveTo: string) {
  if (deleting.value && await remove(deleting.value.id, moveTo)) deleting.value = null
}
</script>

<template>
  <h1 class="text-2xl font-semibold">{{ t('categories.title') }}</h1>
  <p class="text-muted">{{ t('categories.description') }}</p>
  <form class="flex flex-wrap items-end gap-2" @submit.prevent="add">
    <UFormField :label="t('categories.new')" class="min-w-0 flex-1 basis-52">
      <UInput v-model="name" :maxlength="100" autocomplete="off" required class="w-full" />
    </UFormField>
    <UButton type="submit" :disabled="pending || !name.trim()">{{ t('categories.add') }}</UButton>
  </form>
  <ErrorAlert v-if="errorCode && !deleting" :code="errorCode" />

  <ul class="divide-y divide-default" :aria-label="t('categories.title')">
    <!-- le nom dans la clé : une fois renommée, la ligne revient à l'affichage -->
    <CategoryRow
      v-for="c in categories" :key="`${c.id} ${c.name}`" :category="c" :pending="pending"
      @rename="(newName) => rename(c.id, newName)" @remove="deleting = c"
    />
  </ul>
  <DeleteCategoryDialog
    v-if="deleting" :category="deleting" :others="others" :pending="pending" :error-code="errorCode"
    @confirm="confirmDeletion" @close="deleting = null"
  />
</template>
