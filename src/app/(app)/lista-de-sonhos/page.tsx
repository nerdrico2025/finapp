import { redirect } from 'next/navigation'

// A Lista de Sonhos agora fica em Objetivos.
export default function DreamListPage() {
  redirect('/objetivos?aba=sonhos')
}
