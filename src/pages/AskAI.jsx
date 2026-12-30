import { useEffect, useRef, useState } from 'react'
import { useBikes } from '../context/BikeContext'
import { supabase } from '../lib/supabaseClient'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { BackHeader } from '../components/Header.jsx'
import { ChevronRightIcon } from '../components/icons/Icon.jsx'

const HISTORY_LIMIT = 100

const PROMPTS = [
  'Suggest a service schedule',
  'How can I improve my mileage?',
  "What's due soon on my bike?",
  'What tyre pressure should I use?',
]

// Each bike has its own saved chat, so switching bikes starts this screen afresh.
export default function AskAI() {
  const { activeBike } = useBikes()
  return <BikeChat key={activeBike?.id || 'none'} activeBike={activeBike} />
}

function BikeChat({ activeBike }) {
  const bikeId = activeBike?.id
  const [loadingHistory, setLoadingHistory] = useState(!!bikeId)
  const [notice, setNotice] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }) }, [messages, busy])

  useEffect(() => {
    if (!bikeId) return
    let active = true
    supabase.from('ai_messages').select('role, content')
      .eq('bike_id', bikeId)
      .order('created_at', { ascending: false }).order('role')
      .limit(HISTORY_LIMIT)
      .then(({ data, error }) => {
        if (!active) return
        if (error) setNotice("Couldn't load your earlier chat.")
        // Anything asked while this was loading stays below the older messages.
        else setMessages((m) => [...data.reverse(), ...m])
        setLoadingHistory(false)
      })
    return () => { active = false }
  }, [bikeId])

  const saveExchange = async (question, answer) => {
    if (!bikeId) return
    const { error } = await supabase.from('ai_messages').insert([
      { bike_id: bikeId, role: 'user', content: question },
      { bike_id: bikeId, role: 'assistant', content: answer },
    ])
    setNotice(error ? "The last answer couldn't be saved, so it won't be here next time." : '')
  }

  const clearChat = async () => {
    setClearing(true)
    const { error } = await supabase.from('ai_messages').delete().eq('bike_id', bikeId)
    setClearing(false)
    setConfirmClear(false)
    if (error) return setNotice("Couldn't clear the chat. Please try again.")
    setNotice('')
    setMessages([])
  }

  const send = async (text) => {
    const question = (text ?? input).trim()
    if (!question || busy) return
    setInput('')
    setMessages((m) => [...m, { role: 'user', content: question }])
    setBusy(true)
    try {
      const { data, error } = await supabase.functions.invoke('ask-ai', {
        body: {
          question,
          bike: activeBike ? { name: activeBike.name, make: activeBike.make, odometer_km: activeBike.odometer_km } : null,
        },
      })
      // The reason is in the response body, not in error.message.
      if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || 'Check your connection and try again.')
      if (data?.error) throw new Error(data.error)
      if (data?.answer) saveExchange(question, data.answer)
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          content: data?.answer || "Sorry, I couldn't find an answer.",
          truncated: !!data?.truncated,
        },
      ])
    } catch (err) {
      setMessages((m) => [
        ...m,
        { role: 'assistant', content: `I couldn't answer that. ${err.message}`, failed: true, retryText: question },
      ])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col h-dvh">
      <BackHeader title="Ask AI" to="/">
        {bikeId && messages.length > 0 && !busy && (
          <button onClick={() => setConfirmClear(true)} className="tap h-11 text-link font-medium">Clear</button>
        )}
      </BackHeader>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4">
        {loadingHistory && messages.length === 0 ? (
          <p className="text-center text-sm text-muted pt-10">Loading your chat…</p>
        ) : messages.length === 0 ? (
          <div className="py-5">
            <p className="text-muted mb-4">Answers are about your {activeBike?.name || 'bike'}, using live web search. They can be wrong, so check anything safety-critical in your owner's manual.</p>
            <div className="list">
              {PROMPTS.map((text) => (
                <button key={text} onClick={() => send(text)} className="row tap"><span className="flex-1">{text}</span><ChevronRightIcon /></button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5 py-5">
            {messages.map((m, i) => (
              <ChatBubble key={i} message={m} onRetry={() => send(m.retryText)} />
            ))}
            {busy && (
              <p role="status" className="text-muted">Looking it up…</p>
            )}
          </div>
        )}
      </div>

      <div className="safe-bottom shrink-0 px-4 pt-3 border-t border-line bg-ground">
        {notice && <p className="text-xs text-muted mb-2">{notice}</p>}
        <form onSubmit={(e) => { e.preventDefault(); send() }} className="flex items-center gap-2">
          <input
            ref={inputRef}
            className="input flex-1"
            aria-label="Your question"
            placeholder="Ask about your bike"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={1000}
            disabled={busy}
          />
          <button type="submit" disabled={busy || !input.trim()} aria-label="Send" className="tap w-12 h-12 rounded-lg bg-accent flex items-center justify-center shrink-0 disabled:opacity-40">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </form>
      </div>

      {confirmClear && (
        <ConfirmDialog
          title="Clear this chat?"
          message={`This permanently deletes your saved questions and answers about ${activeBike.name}.`}
          confirmLabel="Clear" busyLabel="Clearing…"
          onCancel={() => setConfirmClear(false)} onConfirm={clearChat} busy={clearing}
        />
      )}
    </div>
  )
}

function ChatBubble({ message, onRetry }) {
  const { role, content, failed, truncated } = message

  if (role === 'user') {
    return (
      <div className="self-end max-w-[85%] ml-auto">
        <div className="bg-panel rounded-xl px-4 py-3 whitespace-pre-wrap">
          {content}
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-[92%]">
      <div className="min-w-0">
        <div className={`leading-relaxed ${failed ? 'text-alert' : ''}`}>
          {failed ? content : <FormattedAnswer text={content} />}
        </div>
        {truncated && (
          <p className="text-sm text-muted mt-1.5 px-1">This answer may be cut off. Ask "continue" for more.</p>
        )}
        {failed && (
          <button onClick={onRetry} className="text-[13px] font-semibold text-link mt-1.5">Try again</button>
        )}
      </div>
    </div>
  )
}

// Renders the AI's answer with basic markdown-style structure (bold text,
// bullet lists, numbered lists) instead of dumping raw "**" and "-"
// characters onto the screen as a wall of plain text.
function FormattedAnswer({ text }) {
  const lines = text.split('\n')
  const blocks = []
  let listBuffer = []
  let listType = null

  const flushList = () => {
    if (listBuffer.length === 0) return
    const Tag = listType === 'ol' ? 'ol' : 'ul'
    blocks.push(
      <Tag key={blocks.length} className={Tag === 'ol' ? 'list-decimal pl-5 space-y-1 my-1.5' : 'list-disc pl-5 space-y-1 my-1.5'}>
        {listBuffer.map((item, i) => <li key={i}>{renderInline(item)}</li>)}
      </Tag>
    )
    listBuffer = []
    listType = null
  }

  lines.forEach((raw) => {
    const line = raw.trim()
    const bulletMatch = /^[-*•]\s+(.*)/.exec(line)
    const numberMatch = /^\d+[.)]\s+(.*)/.exec(line)

    if (bulletMatch) {
      if (listType && listType !== 'ul') flushList()
      listType = 'ul'
      listBuffer.push(bulletMatch[1])
    } else if (numberMatch) {
      if (listType && listType !== 'ol') flushList()
      listType = 'ol'
      listBuffer.push(numberMatch[1])
    } else {
      flushList()
      if (line) blocks.push(<p key={blocks.length} className="my-1.5 first:mt-0">{renderInline(line)}</p>)
    }
  })
  flushList()

  return <div className="[&>*:last-child]:mb-0 [&>*:first-child]:mt-0">{blocks}</div>
}

// Turns **bold** segments into <strong> without pulling in a full markdown
// parser dependency for what's otherwise plain text.
function renderInline(text) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
    }
    return <span key={i}>{part}</span>
  })
}
