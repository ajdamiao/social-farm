import { type LoaderFunctionArgs, createBrowserRouter } from 'react-router'
import { loadScreen } from '@/lib/load-screen'
import { AgendaPage } from '@/pages/agenda'
import { PageError, PanelError } from '@/pages/error'
import { DevicesPage } from '@/pages/devices'
import { HomePage } from '@/pages/home'
import { AppLayout } from '@/pages/layout'
import { NotFoundPage } from '@/pages/not-found'
import { PersonaPage } from '@/pages/persona'
import { WarmupPage } from '@/pages/warmup'
import { WarmupAccountPage } from '@/pages/warmup-account'
import type {
  AgendaScreen, DevicesScreen, HomeScreen, PanelScreen, PersonaScreen, WarmupAccountScreen, WarmupScreen,
} from '@/server/screens'

const searchOf = (request: Request): string => new URL(request.url).search

export const router = createBrowserRouter([
  {
    loader: ({ request }: LoaderFunctionArgs) => loadScreen<PanelScreen>('/painel', request.signal),
    Component: AppLayout,
    ErrorBoundary: PanelError,
    HydrateFallback: () => null,
    children: [
      {
        // Sem caminho próprio: serve para o erro de uma página aparecer sem perder a barra lateral.
        ErrorBoundary: PageError,
        children: [
          {
            index: true,
            loader: ({ request }: LoaderFunctionArgs) => loadScreen<HomeScreen>(`/inicio${searchOf(request)}`, request.signal),
            Component: HomePage,
          },
          {
            path: 'personas/:id',
            loader: ({ request, params }: LoaderFunctionArgs) =>
              loadScreen<PersonaScreen>(`/personas/${params.id}${searchOf(request)}`, request.signal),
            Component: PersonaPage,
          },
          {
            path: 'aquecimento',
            loader: ({ request }: LoaderFunctionArgs) => loadScreen<WarmupScreen>('/aquecimento', request.signal),
            Component: WarmupPage,
          },
          {
            path: 'aquecimento/:id',
            loader: ({ request, params }: LoaderFunctionArgs) =>
              loadScreen<WarmupAccountScreen>(`/aquecimento/${params.id}`, request.signal),
            Component: WarmupAccountPage,
          },
          {
            path: 'agenda',
            loader: ({ request }: LoaderFunctionArgs) => loadScreen<AgendaScreen>('/agenda', request.signal),
            Component: AgendaPage,
          },
          {
            path: 'aparelhos',
            loader: ({ request }: LoaderFunctionArgs) => loadScreen<DevicesScreen>('/aparelhos', request.signal),
            Component: DevicesPage,
          },
          { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
])
