/**
 * Eén les: uittreksel, begrippen, flitskaarten en de foto's, plus knoppen om te oefenen of een proeftoets te maken.
 * Wordt de les nog gemaakt, dan kijken we elke 5 seconden of hij klaar is (je krijgt ook een pushbericht).
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { Stack, router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native'

import { authHeaders, BASE_URL, createTest, deleteLesson, fetchLesson, makeExtras, makeQuestions, retryLesson } from '@/api'
import type { ExtraPart, Lesson, TopicStat } from '@/api'
import { Flashcards } from '@/components/flashcards'
import { Icon } from '@/components/icon'
import { RichText } from '@/components/rich-text'
import { SubjectChip } from '@/components/subject-chip'
import { ThemedText } from '@/components/themed-text'
import { Button, Card, Chips, Grid, Loading, Notice, Screen } from '@/components/ui'
import { DisplayFont, Radius, Spacing } from '@/constants/theme'
import { useLayout } from '@/hooks/use-layout'
import { useTheme } from '@/hooks/use-theme'
import { etaText, remainingText } from '@/lib/eta'

type Tab = 'uittreksel' | 'begrippen' | 'kaarten' | 'fotos'

export default function LessonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const lessonId = Number(id)
  const theme = useTheme()
  const queryClient = useQueryClient()
  const lesson = useQuery({
    queryKey: ['lesson', lessonId],
    queryFn: async () => {
      const r = await fetchLesson(lessonId)
      if (!r.ok) throw new Error(r.error.message)
      return r.data
    },
    refetchInterval: (q) =>
      q.state.data?.status === 'processing' || q.state.data?.makingQuestions || q.state.data?.makingExtras ? 5000 : false,
  })

  // Klaar gekomen terwijl je keek: ook de lijst bijwerken.
  const status = lesson.data?.status
  useEffect(() => {
    if (status === 'ready') queryClient.invalidateQueries({ queryKey: ['lessons'] })
  }, [status, queryClient])

  const remove = () =>
    Alert.alert('Les verwijderen?', 'De les, de foto’s en de vragen zijn daarna weg. Je toetsresultaten blijven staan.', [
      { text: 'Annuleren', style: 'cancel' },
      {
        text: 'Verwijderen',
        style: 'destructive',
        onPress: async () => {
          await deleteLesson(lessonId)
          queryClient.invalidateQueries({ queryKey: ['lessons'] })
          router.back()
        },
      },
    ])

  return (
    <>
      <Stack.Screen
        options={{
          title: lesson.data?.title ?? '',
          headerRight: () => (
            <Pressable accessibilityLabel="Les verwijderen" onPress={remove} hitSlop={12}>
              <Icon name="trash" size={20} tintColor={theme.destructive} />
            </Pressable>
          ),
        }}
      />
      {lesson.isLoading ? (
        <Loading />
      ) : lesson.isError || !lesson.data ? (
        <Screen edges={[]}>
          <Notice kind="error">{(lesson.error as Error | null)?.message ?? 'Les niet gevonden'}</Notice>
        </Screen>
      ) : (
        <LessonBody lesson={lesson.data} />
      )}
    </>
  )
}

function LessonBody({ lesson }: { lesson: Lesson }) {
  const theme = useTheme()
  const { isTablet } = useLayout()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('uittreksel')
  const [count, setCount] = useState<'10' | '20' | '30'>('20')

  const start = useMutation({
    mutationFn: async (mode: 'oefenen' | 'proeftoets') => {
      const r = await createTest({ mode, lessonIds: [lesson.id], count: mode === 'oefenen' ? 15 : Number(count) })
      if (!r.ok) throw new Error(r.error.message)
      return r.data.id
    },
    onSuccess: (id) => router.push(`/toets/${id}`),
  })
  const more = useMutation({
    mutationFn: async () => {
      const r = await makeQuestions(lesson.id)
      if (!r.ok) throw new Error(r.error.message)
      return r.data.message
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['lesson', lesson.id] }),
  })
  const retry = useMutation({
    mutationFn: () => retryLesson(lesson.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['lesson', lesson.id] }),
  })

  if (lesson.status === 'processing')
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center', paddingVertical: Spacing.five }}>
          <ActivityIndicator color={theme.primary} size="large" />
          <ThemedText style={styles.h2}>Je les wordt gemaakt</ThemedText>
          {lesson.processingEtaSeconds ? (
            <ProcessingProgress pages={lesson.pages.length} startedAt={lesson.processingStartedAt ?? null} etaSeconds={lesson.processingEtaSeconds} />
          ) : (
            <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>
              Dit duurt meestal 1 tot 3 minuten. Je mag de app gerust sluiten: je krijgt een berichtje als hij klaar is.
            </ThemedText>
          )}
        </Card>
      </Screen>
    )

  if (lesson.status === 'error' || !lesson.content)
    return (
      <Screen edges={[]}>
        <Notice kind="error">{lesson.error ?? 'Het maken van deze les is niet gelukt.'}</Notice>
        {lesson.creditReturned ? <Notice kind="ok">Deze les kost je niets: je les-tegoed is teruggezet.</Notice> : null}
        {lesson.canRetry === false ? (
          // Geen lesstof op de foto's: met dezelfde foto's komt er weer hetzelfde uit, dus een nieuwe les maken.
          <Button title="Nieuwe les maken" icon="camera.fill" onPress={() => router.replace('/(tabs)/nieuw')} />
        ) : (
          <Button title="Opnieuw proberen" icon="arrow.clockwise" loading={retry.isPending} onPress={() => retry.mutate()} />
        )}
      </Screen>
    )

  const c = lesson.content
  const hasQuestions = c.vragen.length > 0
  const offer = lesson.extrasAvailable ?? []

  return (
    <Screen edges={[]}>
      <View style={{ gap: Spacing.one }}>
        <SubjectChip subject={lesson.subject} />
        <ThemedText style={styles.h1}>{lesson.title}</ThemedText>
        <ThemedText themeColor="textSecondary">{c.korteSamenvatting}</ThemedText>
      </View>

      {hasQuestions ? (
        <Card>
          <ThemedText type="smallBold">Overhoren</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {c.vragen.length} vragen{lesson.freshCount ? `, waarvan ${lesson.freshCount} nog niet gehad` : ''}.
          </ThemedText>
          <Button title="Oefenen" icon="checklist" loading={start.isPending && start.variables === 'oefenen'} onPress={() => start.mutate('oefenen')} />
          <View style={styles.testRow}>
            <Chips
              options={[
                { id: '10', label: '10' },
                { id: '20', label: '20' },
                { id: '30', label: '30' },
              ]}
              value={count}
              onChange={setCount}
            />
            <Button
              title="Proeftoets"
              kind="secondary"
              icon="graduationcap.fill"
              style={{ flex: 1 }}
              loading={start.isPending && start.variables === 'proeftoets'}
              onPress={() => start.mutate('proeftoets')}
            />
          </View>
          {start.isError ? <Notice kind="error">{(start.error as Error).message}</Notice> : null}
          <Button
            title={lesson.makingQuestions || more.isPending ? 'Nieuwe vragen worden gemaakt…' : 'Maak nieuwe vragen'}
            kind="ghost"
            disabled={lesson.makingQuestions || more.isPending}
            onPress={() => more.mutate()}
          />
          {more.data ? <Notice kind="ok">{more.data}</Notice> : null}
          {more.isError ? <Notice kind="error">{(more.error as Error).message}</Notice> : null}
        </Card>
      ) : lesson.makingQuestions ? (
        <QuestionsProgress startedAt={lesson.questionsStartedAt ?? null} etaSeconds={lesson.questionsEtaSeconds ?? 80} />
      ) : null}

      {lesson.topics.some((t) => t.verdict !== 'onbekend') ? <Topics topics={lesson.topics} /> : null}

      <Chips
        options={[
          { id: 'uittreksel', label: 'Uittreksel' },
          { id: 'begrippen', label: 'Begrippen' },
          { id: 'kaarten', label: 'Flitskaarten' },
          { id: 'fotos', label: "Foto's" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'uittreksel' ? <Summary lesson={lesson} /> : null}
      {tab === 'uittreksel' && offer.includes('tabellen') ? <MakeExtras lesson={lesson} part="tabellen" /> : null}
      {(tab === 'begrippen' || tab === 'kaarten') && offer.includes('begrippen') ? <MakeExtras lesson={lesson} part="begrippen" /> : null}
      {tab === 'begrippen' ? (
        c.begrippen.length ? (
          // Op een tablet twee kolommen begrippen naast elkaar.
          <Grid>
            {c.begrippen.map((b, i) => (
              <Card key={i} style={isTablet ? { flex: 1 } : undefined}>
                <ThemedText style={{ fontWeight: 700, fontSize: 17 }}>{b.term}</ThemedText>
                <ThemedText>{b.uitleg}</ThemedText>
                {b.voorbeeld ? <ThemedText themeColor="textSecondary">Bijv. {b.voorbeeld}</ThemedText> : null}
              </Card>
            ))}
          </Grid>
        ) : offer.includes('begrippen') ? null : (
          <ThemedText themeColor="textSecondary">Deze les heeft geen begrippen.</ThemedText>
        )
      ) : null}
      {tab === 'kaarten' && !(offer.includes('begrippen') && !c.begrippen.length) ? <Flashcards cards={c.begrippen} /> : null}
      {tab === 'fotos' ? <Photos lesson={lesson} /> : null}
    </Screen>
  )
}

/**
 * Stap 1 van het maken van een les: de AI leest de foto's. Het balkje loopt op de verwachte duur die de website
 * uitrekent uit echte lessen met evenveel foto's, en op de echte starttijd (dus niet opnieuw na terugkomen).
 */
function ProcessingProgress({ pages, startedAt, etaSeconds }: { pages: number; startedAt: string | null; etaSeconds: number }) {
  const theme = useTheme()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const start = startedAt ? new Date(startedAt).getTime() : now
  const elapsed = Math.max(0, (now - start) / 1000)
  const pct = Math.min(95, Math.round(5 + (elapsed / etaSeconds) * 90))
  const text =
    elapsed < etaSeconds * 1.3
      ? `Met ${pages === 1 ? '1 foto' : `${pages} foto's`} duurt dit ${etaText(etaSeconds)}. ${remainingText(etaSeconds - elapsed)}`
      : 'Het duurt wat langer dan normaal, maar hij is nog bezig.'
  return (
    <View style={{ alignSelf: 'stretch', gap: Spacing.two }}>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.muted, overflow: 'hidden' }}>
        <View style={{ height: 8, width: `${pct}%`, backgroundColor: theme.primary, borderRadius: 4 }} />
      </View>
      <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>
        {text} Je mag de app gerust sluiten: je krijgt een berichtje als hij klaar is.
      </ThemedText>
    </View>
  )
}

/**
 * Stap 2 van het maken van een les: het uittreksel staat er al, de toetsvragen worden nog gemaakt.
 * Het balkje loopt vol op basis van de verstreken tijd; de les wordt elke 5 seconden opnieuw opgehaald.
 */
function QuestionsProgress({ startedAt, etaSeconds }: { startedAt: string | null; etaSeconds: number }) {
  const theme = useTheme()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const start = startedAt ? new Date(startedAt).getTime() : now
  const elapsed = Math.max(0, (now - start) / 1000)
  const pct = Math.min(95, Math.round(5 + (elapsed / etaSeconds) * 90))
  const left = Math.max(0, Math.round(etaSeconds - elapsed))
  const minutes = Math.round(left / 60)
  const text =
    left <= 5 ? 'Bijna klaar…' : `Nog ongeveer ${left < 60 ? `${left} seconden` : minutes === 1 ? 'een minuut' : `${minutes} minuten`}.`
  return (
    <Card>
      <ThemedText type="smallBold">Toetsvragen worden gemaakt</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {text} Lees intussen alvast het uittreksel.
      </ThemedText>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.muted, overflow: 'hidden' }}>
        <View style={{ height: 8, width: `${pct}%`, backgroundColor: theme.primary, borderRadius: 4 }} />
      </View>
    </Card>
  )
}

/** Knop om begrippen (en flitskaarten) of overzichten achteraf te laten maken, als ze bij het maken uit stonden. */
function MakeExtras({ lesson, part }: { lesson: Lesson; part: ExtraPart }) {
  const queryClient = useQueryClient()
  const make = useMutation({
    mutationFn: async () => {
      const r = await makeExtras(lesson.id, [part])
      if (!r.ok) throw new Error(r.error.message)
      return r.data.message
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['lesson', lesson.id] }),
  })
  const busy = make.isPending || !!lesson.makingExtras
  const label = part === 'begrippen' ? 'begrippen en flitskaarten' : 'overzichten (rijtjes, jaartallen, vervoegingen)'
  return (
    <Card>
      <ThemedText type="smallBold">{part === 'begrippen' ? 'Nog geen begrippen' : 'Ook overzichten?'}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {busy ? 'Wordt gemaakt… dit duurt ongeveer een halve minuut.' : `Stond het uit bij het maken van deze les? Laat de ${label} er nu bij maken.`}
      </ThemedText>
      <Button title={busy ? 'Wordt gemaakt…' : 'Maak ze erbij'} icon="sparkles" kind="secondary" loading={busy} disabled={busy} onPress={() => make.mutate()} />
      {make.isError ? <Notice kind="error">{(make.error as Error).message}</Notice> : null}
    </Card>
  )
}

function Summary({ lesson }: { lesson: Lesson }) {
  const theme = useTheme()
  const c = lesson.content!
  return (
    <View style={{ gap: Spacing.three }}>
      {c.kernpunten.length ? (
        <Card>
          <ThemedText type="smallBold">Het belangrijkste</ThemedText>
          {c.kernpunten.map((k, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Icon name="star.fill" size={14} tintColor={theme.secondary} style={{ marginTop: 5 }} />
              <View style={{ flex: 1 }}>
                <RichText text={k} />
              </View>
            </View>
          ))}
        </Card>
      ) : null}
      {c.secties.map((s, i) => (
        <Card key={i}>
          <ThemedText style={styles.h2}>{s.titel}</ThemedText>
          <RichText text={s.inhoud} />
          {s.sidenotes.map((n, j) => (
            <View key={j} style={[styles.sidenote, { backgroundColor: theme.muted, borderLeftColor: theme.secondary }]}>
              <ThemedText type="smallBold" style={{ textTransform: 'capitalize' }}>
                {n.soort}
              </ThemedText>
              <ThemedText type="small">{n.tekst}</ThemedText>
            </View>
          ))}
        </Card>
      ))}
      {c.tabellen.map((t, i) => (
        <Card key={`t${i}`}>
          <ThemedText style={styles.h2}>{t.titel}</ThemedText>
          <View style={{ gap: 1, backgroundColor: theme.border, borderRadius: Radius.sm, overflow: 'hidden' }}>
            {[t.kolommen, ...t.rijen].map((row, r) => (
              <View key={r} style={{ flexDirection: 'row', gap: 1 }}>
                {row.map((cell, k) => (
                  <ThemedText
                    key={k}
                    type={r === 0 ? 'smallBold' : 'small'}
                    style={{ flex: 1, padding: Spacing.two, backgroundColor: r === 0 ? theme.muted : theme.backgroundElement }}>
                    {cell}
                  </ThemedText>
                ))}
              </View>
            ))}
          </View>
        </Card>
      ))}
    </View>
  )
}

function Topics({ topics }: { topics: TopicStat[] }) {
  const theme = useTheme()
  const color = (v: TopicStat['verdict']) =>
    v === 'voldoende' ? theme.success : v === 'twijfel' ? theme.warning : v === 'onvoldoende' ? theme.destructive : theme.textSecondary
  const label = (v: TopicStat['verdict']) =>
    v === 'voldoende' ? 'Voldoende' : v === 'twijfel' ? 'Twijfel' : v === 'onvoldoende' ? 'Nog oefenen' : 'Nog te weinig geoefend'
  return (
    <Card>
      <ThemedText type="smallBold">Hoe sta je ervoor?</ThemedText>
      {topics.map((t) => (
        <View key={t.topic} style={styles.topic}>
          <ThemedText style={{ flex: 1 }}>{t.topic}</ThemedText>
          <ThemedText type="smallBold" style={{ color: color(t.verdict) }}>
            {label(t.verdict)}
          </ThemedText>
        </View>
      ))}
    </Card>
  )
}

function Photos({ lesson }: { lesson: Lesson }) {
  const [headers, setHeaders] = useState<Record<string, string> | null>(null)
  useEffect(() => {
    authHeaders().then(setHeaders)
  }, [])
  if (!headers) return <Loading />
  return (
    // Op een tablet twee foto's naast elkaar.
    <Grid>
      {lesson.pages.map((p) => (
        <Image
          key={p.id}
          // ?w=1600: de website stuurt een verkleinde foto (oudere website negeert het en stuurt het origineel).
          // Scheelt data en voorkomt dat expo-image grote foto's op het hoofdthread moet verkleinen.
          source={{ uri: `${BASE_URL.replace(/\/api\/v1$/, '')}${p.url}?w=1600`, headers }}
          recyclingKey={String(p.id)}
          style={{ width: '100%', aspectRatio: 3 / 4, borderRadius: Radius.md }}
          contentFit="contain"
          accessibilityLabel={`Foto ${p.position + 1}`}
        />
      ))}
    </Grid>
  )
}

const styles = StyleSheet.create({
  h1: { fontSize: 28, lineHeight: 34, fontFamily: DisplayFont.extraBold, letterSpacing: -0.5 },
  h2: { fontSize: 20, lineHeight: 26, fontFamily: DisplayFont.bold },
  testRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  sidenote: { borderLeftWidth: 4, borderRadius: Radius.sm, padding: Spacing.two, gap: 2 },
  topic: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
})
