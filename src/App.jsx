import { useState, useEffect, useRef } from 'react'
import jazzCover from './assets/images/jazz.svg'
import quizCover from './assets/images/quiz.svg'
import boardgamesCover from './assets/images/boardgames.svg'
import sportCover from './assets/images/sport.svg'
import { supabase } from './supabaseClient'
import { formatEventDate, formatEventDateTime, parseDateInput } from './dateUtils'

const CATEGORIES = ['Все', 'От людей', 'Концерты', 'Квизы', 'Настолки', 'Спорт', 'Кино и театр', 'Выставки', 'Мастер-классы', 'Прогулки', 'Вечеринки', 'Другое']

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']



const STORAGE_KEYS = {
  events: 'afisha_events',
  interested: 'afisha_interested',
  goingTo: 'afisha_goingTo',
  comments: 'afisha_comments',
}

function loadFromStorage(key, defaultValue) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return defaultValue
    return JSON.parse(raw)
  } catch {
    return defaultValue
  }
}

function saveToStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value))
}

const FallbackCover = ({ className = '' }) => (
  <div className={`absolute inset-0 z-0 flex items-center justify-center ${className}`} aria-hidden="true">
    <div className="w-full h-full bg-gradient-to-br from-gray-800 via-gray-900 to-gray-800/90 flex flex-col items-center justify-center gap-3 p-6">
      <svg className="w-12 h-12 text-gray-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4" />
        <path d="M8 2v4" />
        <path d="M3 10h18" />
        <path d="M19 7 21 9 M21 7 19 9" stroke-width="1.2" opacity="0.5" />
      </svg>
      <p className="text-xs text-gray-500">Обложки нет</p>
    </div>
  </div>
)

const mapDbEvent = (db) => ({
  id: db.id,
  title: db.title,
  category: db.category,
  customCategory: db.custom_category || '',
  date: db.date,
  timeKey: db.time_key,
  rawDate: db.raw_date || '',
  rawTime: db.raw_time || '',
  place: db.place,
  address: db.address,
  venue_name: db.venue_name || '',
  location_area: db.location_area || '',
  discounts: db.discounts || '',
  restrictions: db.restrictions || '',
  price: db.price,
  maxParticipants: db.max_participants ?? null,
  description: db.description,
  rules: db.rules || [],
  images: db.images || [],
  interested: db.interested ?? 0,
  isCustom: db.is_custom ?? true,
  ownerToken: db.owner_token,
})

const mapDbComment = (c) => ({
  id: c.id,
  name: c.name,
  text: c.text,
  time:
    c.time ||
    new Date(c.created_at).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
})

const isSameOrContained = (a, b) => {
  if (!a || !b) return false
  const al = String(a).trim().toLowerCase()
  const bl = String(b).trim().toLowerCase()
  return al === bl || al.includes(bl) || bl.includes(al)
}

const pickPrimaryVenue = (a, b) => {
  const v = String(a || '').trim()
  const l = String(b || '').trim()
  if (!v) return l
  if (!l) return v
  return l.length >= v.length ? l : v
}

function App() {
  const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
  const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
  const useSupabase = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

  const OWNER_TOKEN_KEY = 'afisha_owner_token'
  const [ownerToken] = useState(() => {
    let token = localStorage.getItem(OWNER_TOKEN_KEY)
    if (!token) {
      token = crypto.randomUUID()
      localStorage.setItem(OWNER_TOKEN_KEY, token)
    }
    return token
  })

  const runCloud = async (cb) => {
    if (!useSupabase) return null
    try {
      return await cb()
    } catch (err) {
      console.error('Supabase error:', err)
      return null
    }
  }

  const [events, setEvents] = useState(() =>
    useSupabase ? [] : loadFromStorage(STORAGE_KEYS.events, [])
  )
  const [interestedCounts, setInterestedCounts] = useState(() =>
    useSupabase ? {} : loadFromStorage(STORAGE_KEYS.interested, {})
  )
  const [goingTo, setGoingTo] = useState(() => {
    const raw = loadFromStorage(STORAGE_KEYS.goingTo, [])
    return new Set(raw)
  })
  const [comments, setComments] = useState(() =>
    useSupabase ? {} : loadFromStorage(STORAGE_KEYS.comments, {})
  )
  const [modalId, setModalId] = useState(null)
  const [currentImageIndex, setCurrentImageIndex] = useState(0)
  const [brokenImages, setBrokenImages] = useState(new Set())
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lightboxEventId, setLightboxEventId] = useState(null)
  const [lightboxImageIndex, setLightboxImageIndex] = useState(0)
  const [activeCategory, setActiveCategory] = useState('Все')
  const [newName, setNewName] = useState('')
  const [newText, setNewText] = useState('')
  const [confirmModal, setConfirmModal] = useState(null)
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [editingEventId, setEditingEventId] = useState(null)
  const [editFormData, setEditFormData] = useState(null)
  const [deleteConfirmId, setDeleteConfirmId] = useState(null)
  const [menu, setMenu] = useState(null) // { id, x, y } | null
  const [searchQuery, setSearchQuery] = useState('')
  const [isMoreCategoriesOpen, setIsMoreCategoriesOpen] = useState(false)
  const moreRef = useRef(null)

  const [formData, setFormData] = useState({
    title: '',
    category: 'От людей',
    date: '',
    time: '',
    place: '',
    address: '',
    venue_name: '',
    location_area: '',
    discounts: '',
    restrictions: '',
    price: '',
    maxParticipants: '',
    description: '',
    rules: '',
  })
  const [previewImages, setPreviewImages] = useState([])
  const today = new Date()
  const [dateSegments, setDateSegments] = useState({
    day: String(today.getDate()).padStart(2, '0'),
    month: String(today.getMonth() + 1).padStart(2, '0'),
    year: String(today.getFullYear()),
  })
  const [timeSegments, setTimeSegments] = useState({ hours: '19', minutes: '00' })

  const resetCreateForm = () => {
    const today = new Date()
    const defaultDay = String(today.getDate()).padStart(2, '0')
    const defaultMonth = String(today.getMonth() + 1).padStart(2, '0')
    const defaultYear = String(today.getFullYear())
    setFormData({
      title: '',
      category: 'От людей',
      date: `${defaultYear}-${defaultMonth}-${defaultDay}`,
      time: '19:00',
      place: '',
      address: '',
      venue_name: '',
      location_area: '',
      discounts: '',
      restrictions: '',
      price: '',
      maxParticipants: '',
      description: '',
      rules: '',
    })
    setPreviewImages([])
  }

  useEffect(() => {
    if (!createModalOpen) return
    const today = new Date()
    const defaultDay = String(today.getDate()).padStart(2, '0')
    const defaultMonth = String(today.getMonth() + 1).padStart(2, '0')
    const defaultYear = String(today.getFullYear())
    if (editingEventId && editFormData) {
      const [y, m, d] = (editFormData.date || '').split('-')
      const [h, min] = (editFormData.time || '').split(':')
      setDateSegments({ day: d || defaultDay, month: m || defaultMonth, year: y || defaultYear })
      setTimeSegments({ hours: h || '19', minutes: min || '00' })
    } else {
      const defaultDateStr = `${defaultYear}-${defaultMonth}-${defaultDay}`
      const defaultTimeStr = '19:00'
      setDateSegments({ day: defaultDay, month: defaultMonth, year: defaultYear })
      setTimeSegments({ hours: '19', minutes: '00' })
      setFormData(prev => ({ ...prev, date: defaultDateStr, time: defaultTimeStr }))
    }
  }, [createModalOpen, editingEventId, editFormData])

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (moreRef.current && !moreRef.current.contains(e.target)) {
        setIsMoreCategoriesOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.events, events)
  }, [events])
  useEffect(() => {
    saveToStorage(STORAGE_KEYS.interested, interestedCounts)
  }, [interestedCounts])
  useEffect(() => {
    saveToStorage(STORAGE_KEYS.goingTo, Array.from(goingTo))
  }, [goingTo])
  useEffect(() => {
    saveToStorage(STORAGE_KEYS.comments, comments)
  }, [comments])

  useEffect(() => {
    if (!useSupabase) return
    let cancelled = false
    const loadFromCloud = async () => {
      try {
        const { data: eventsData, error: eventsError } = await supabase
          .from('events')
          .select('*')
          .order('created_at', { ascending: false })
        if (eventsError) throw eventsError

        let dbEvents = eventsData || []


        if (cancelled) return
        setEvents(dbEvents.map(mapDbEvent))
        setInterestedCounts(
          Object.fromEntries(dbEvents.map((e) => [e.id, e.interested || 0]))
        )

        const { data: commentsData } = await supabase
          .from('comments')
          .select('*')
          .order('created_at', { ascending: false })

        if (cancelled) return
        const commentsByEvent = {}
        for (const c of commentsData || []) {
          if (!commentsByEvent[c.event_id]) commentsByEvent[c.event_id] = []
          commentsByEvent[c.event_id].push(mapDbComment(c))
        }
        setComments(commentsByEvent)
      } catch (err) {
        console.error('Не удалось загрузить данные из Supabase:', err)
      }
    }
    loadFromCloud()
    return () => {
      cancelled = true
    }
  }, [useSupabase, ownerToken])

  const filteredEvents = events.filter((e) => {
    const q = searchQuery.trim().toLowerCase()
    const matchCategory =
      activeCategory === 'Все'
        ? true
        : activeCategory === 'Другое'
          ? e.category === 'Другое' || !CATEGORIES.includes(e.category)
          : e.category === activeCategory
    const matchSearch = !q ||
      e.title.toLowerCase().includes(q) ||
      e.place.toLowerCase().includes(q) ||
      e.address.toLowerCase().includes(q) ||
      e.category.toLowerCase().includes(q) ||
      (e.customCategory && e.customCategory.toLowerCase().includes(q))
    return matchCategory && matchSearch
  })

  const extraCategories = CATEGORIES.slice(6)
  const isExtraCategory = extraCategories.includes(activeCategory)

  const openModal = (id) => {
    setModalId(id)
    setCurrentImageIndex(0)
  }

  const closeModal = () => {
    setModalId(null)
    setLightboxOpen(false)
  }

  const openLightbox = (eventId, index = 0) => {
    const ev = events.find((e) => e.id === eventId)
    const images = ev?.images || []
    setLightboxEventId(eventId)
    setLightboxImageIndex(Math.min(Math.max(index, 0), images.length - 1 || 0))
    setLightboxOpen(true)
  }

  const closeLightbox = () => setLightboxOpen(false)

  const prevLightboxImage = () => {
    if (lightboxImages.length <= 1) return
    setLightboxImageIndex((i) => (i - 1 + lightboxImages.length) % lightboxImages.length)
  }

  const nextLightboxImage = () => {
    if (lightboxImages.length <= 1) return
    setLightboxImageIndex((i) => (i + 1) % lightboxImages.length)
  }

  const handleImageChange = (e) => {
    const files = Array.from(e.target.files).slice(0, 3)
    if (files.length === 0) return
    const readers = files.map((file) => {
      return new Promise((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.readAsDataURL(file)
      })
    })
    Promise.all(readers).then((results) => {
      setPreviewImages(results)
    })
  }

  const handleImageError = (e, id) => {
    e.target.style.display = 'none'
    setBrokenImages((prev) => {
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }

  const handleDateSegmentChange = (field, value) => {
    setDateSegments(prev => ({ ...prev, [field]: value }))
    const { day, month, year } = { ...dateSegments, [field]: value }
    if (year && month && day) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      if (editingEventId) {
        setEditFormData({ ...editFormData, date: dateStr })
      } else {
        setFormData({ ...formData, date: dateStr })
      }
    }
  }

  const handleTimeSegmentChange = (field, value) => {
    setTimeSegments(prev => ({ ...prev, [field]: value }))
    const { hours, minutes } = { ...timeSegments, [field]: value }
    if (hours !== '' && minutes !== '') {
      const timeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
      if (editingEventId) {
        setEditFormData({ ...editFormData, time: timeStr })
      } else {
        setFormData({ ...formData, time: timeStr })
      }
    }
  }

  const handleAddEvent = async (e) => {
    e.preventDefault()
    if (!formData.title || !formData.date || !formData.time || !formData.place) {
      alert('Заполните обязательные поля: название, дату, время, место')
      return
    }

    const images = previewImages.length > 0 ? previewImages : [jazzCover]
    const newEvent = {
      id: Date.now(),
      title: formData.title,
      category: formData.category,
      customCategory: '',
      date: formatDate(formData.date, formData.time),
      timeKey: `${formData.date} ${formData.time}`,
      rawDate: formData.date,
      rawTime: formData.time,
      place: formData.place,
      address: formData.address || 'Адрес не указан',
      venue_name: formData.venue_name || '',
      location_area: formData.location_area || '',
      discounts: formData.discounts || '',
      restrictions: formData.restrictions || '',
      price: formData.price || 'Бесплатно',
      maxParticipants: formData.maxParticipants ? Math.max(1, Number(formData.maxParticipants) || 1) : null,
      description: formData.description || 'Описание не добавлено',
      rules: formData.rules ? formData.rules.split('\n').filter(Boolean) : [],
      images: previewImages.length > 0 ? previewImages : [jazzCover],
      interested: 0,
      isCustom: true,
      ownerToken: ownerToken,
    }

    setEvents((prev) => [...prev, newEvent])
    setInterestedCounts((prev) => ({ ...prev, [newEvent.id]: 0 }))
    setComments((prev) => ({ ...prev, [newEvent.id]: [] }))

    if (useSupabase) {
      try {
        const { data, error } = await supabase
          .from('events')
          .insert(toDbEvent(formData, images))
          .select()
          .single()
        if (error) throw error
        const serverEvent = mapDbEvent(data)
        setEvents((prev) => [
          serverEvent,
          ...prev.filter((ev) => ev.id !== newEvent.id),
        ])
        setInterestedCounts((prev) => ({ ...prev, [serverEvent.id]: 0 }))
        setComments((prev) => {
          const next = { ...prev, [serverEvent.id]: prev[newEvent.id] ?? [] }
          delete next[newEvent.id]
          return next
        })
      } catch (err) {
        alert('Не удалось создать событие в Supabase: ' + err.message)
      }
    }

    setFormData({
      title: '',
      category: 'От людей',
      date: '',
      time: '',
      place: '',
      address: '',
      venue_name: '',
      location_area: '',
      discounts: '',
      restrictions: '',
      price: '',
      maxParticipants: '',
      description: '',
      rules: '',
    })
    setPreviewImages([])
    setCreateModalOpen(false)
  }

  const handleInterested = async (id, e) => {
    if (e) e.stopPropagation()
    const isGoing = goingTo.has(id)
    if (isGoing) {
      setInterestedCounts((prev) => ({
        ...prev,
        [id]: Math.max(0, (prev[id] || 0) - 1),
      }))
      setGoingTo((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      if (useSupabase) {
        const nextCount = Math.max(0, (interestedCounts[id] || 0) - 1)
        await runCloud(async () => {
          await supabase.from('events').update({ interested: nextCount }).eq('id', id)
        })
      }
    } else {
      const currentEvent = events.find((ev) => ev.id === id)
      const conflictEvent = events.find(
        (ev) => ev.id !== id && ev.timeKey === currentEvent.timeKey && goingTo.has(ev.id)
      )
      if (conflictEvent) {
        setConfirmModal({ currentId: id, conflictId: conflictEvent.id })
      } else {
        const event = events.find((ev) => ev.id === id)
        if (event.maxParticipants && (interestedCounts[id] || 0) >= event.maxParticipants) {
          return
        }
        setInterestedCounts((prev) => ({
          ...prev,
          [id]: (prev[id] || 0) + 1,
        }))
        setGoingTo((prev) => {
          const next = new Set(prev)
          next.add(id)
          return next
        })
        if (useSupabase) {
          const nextCount = (interestedCounts[id] || 0) + 1
          await runCloud(async () => {
            await supabase.from('events').update({ interested: nextCount }).eq('id', id)
          })
        }
      }
    }
  }

  const handleConfirmInterested = async () => {
    if (!confirmModal) return
    const event = events.find((ev) => ev.id === confirmModal.currentId)
    if (
      event.maxParticipants &&
      (interestedCounts[confirmModal.currentId] || 0) >= event.maxParticipants
    ) {
      setConfirmModal(null)
      return
    }
    setInterestedCounts((prev) => ({
      ...prev,
      [confirmModal.currentId]: (prev[confirmModal.currentId] || 0) + 1,
    }))
    setGoingTo((prev) => {
      const next = new Set(prev)
      next.add(confirmModal.currentId)
      return next
    })
    if (useSupabase) {
      const nextCount = (interestedCounts[confirmModal.currentId] || 0) + 1
      await runCloud(async () => {
        await supabase
          .from('events')
          .update({ interested: nextCount })
          .eq('id', confirmModal.currentId)
      })
    }
    setConfirmModal(null)
  }

  const handleAddComment = async (eventId) => {
    if (!newName.trim() || !newText.trim()) return
    const comment = {
      id: Date.now(),
      name: newName,
      text: newText,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }
    setComments((prev) => ({
      ...prev,
      [eventId]: [comment, ...(prev[eventId] || [])],
    }))
    setNewName('')
    setNewText('')
    if (useSupabase) {
      await runCloud(async () => {
        await supabase.from('comments').insert({
          id: comment.id,
          event_id: eventId,
          name: comment.name,
          text: comment.text,
          time: comment.time,
        })
      })
    }
  }

  const formatDate = (dateStr, timeStr) => formatEventDateTime(dateStr, timeStr)

  const toDbEvent = (formData, images) => ({
    title: formData.title,
    category: formData.category,
    custom_category: '',
    date: formatDate(formData.date, formData.time),
    time_key: `${formData.date} ${formData.time}`,
    raw_date: formData.date,
    raw_time: formData.time,
    place: formData.place,
    address: formData.address || 'Адрес не указан',
    venue_name: formData.venue_name || null,
    location_area: formData.location_area || null,
    discounts: formData.discounts || null,
    restrictions: formData.restrictions || null,
    price: formData.price || 'Бесплатно',
    max_participants:
      formData.maxParticipants
        ? Math.max(1, Number(formData.maxParticipants) || 1)
        : null,
    description: formData.description || 'Описание не добавлено',
    rules: formData.rules ? formData.rules.split('\n').filter(Boolean) : [],
    images: images.length > 0 ? images : [jazzCover],
    interested: 0,
    is_custom: true,
    owner_token: ownerToken,
  })

  const handleEditClick = (id) => {
    const ev = events.find((e) => e.id === id)
    if (!ev) return
    setEditFormData({
      id: ev.id,
      title: ev.title || '',
      category: (!CATEGORIES.includes(ev.category) || ev.category === 'Другое') ? 'Другое' : ev.category,
      date: ev.rawDate ? ev.rawDate : (() => {
        const [datePart] = ev.date.split(' • ')
        const d = parseDateInput(datePart)
        if (!d) return ''
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
      })(),
      time: ev.rawTime ? ev.rawTime : (() => {
        const [, timePart] = ev.date.split(' • ')
        return timePart || ''
      })(),
      place: ev.place,
      address: ev.address,
      venue_name: ev.venue_name || '',
      location_area: ev.location_area || '',
      discounts: ev.discounts || '',
      restrictions: ev.restrictions || '',
      price: ev.price,
      maxParticipants: ev.maxParticipants || '',
      description: ev.description,
      rules: ev.rules.join('\n'),
      customCategory: '',
    })
    setEditingEventId(id)
    setCreateModalOpen(true)
    setPreviewImages(ev.images.filter((img) => typeof img === 'string'))
  }

  const handleSaveEdit = async (e) => {
    e.preventDefault()
    if (!editFormData) return
    if (!editFormData.title || !editFormData.date || !editFormData.time || !editFormData.place) {
      alert('Заполните обязательные поля: название, дату, время, место')
      return
    }

    const originalEvent = events.find((ev) => ev.id === editingEventId)
    if (useSupabase && originalEvent?.ownerToken !== ownerToken) {
      alert('Редактировать событие может только его владелец')
      return
    }

    const updatedEvent = {
      ...editFormData,
      id: editingEventId,
      isCustom: originalEvent?.isCustom ?? true,
      ownerToken: originalEvent?.ownerToken || ownerToken,
      title: editFormData.title,
      category: editFormData.category,
      customCategory: '',
      date: `${formatDate(editFormData.date, editFormData.time)}`,
      timeKey: `${editFormData.date} ${editFormData.time}`,
      rawDate: editFormData.date,
      rawTime: editFormData.time,
      place: editFormData.place,
      address: editFormData.address || 'Адрес не указан',
      venue_name: editFormData.venue_name || '',
      location_area: editFormData.location_area || '',
      discounts: editFormData.discounts || '',
      restrictions: editFormData.restrictions || '',
      price: editFormData.price || 'Бесплатно',
      maxParticipants: editFormData.maxParticipants ? Math.max(1, Number(editFormData.maxParticipants) || 1) : null,
      description: editFormData.description || 'Описание не добавлено',
      rules: editFormData.rules ? editFormData.rules.split('\n').filter(Boolean) : [],
      images: previewImages.length > 0 ? previewImages : [jazzCover],
    }

    setEvents((prev) => prev.map((ev) => (ev.id === editingEventId ? updatedEvent : ev)))
    setBrokenImages((prev) => {
      const next = new Set(prev)
      next.delete(editingEventId)
      return next
    })
    setEditingEventId(null)
    setEditFormData(null)
    setFormData({
      title: '',
      category: 'От людей',
      date: '',
      time: '',
      place: '',
      address: '',
      venue_name: '',
      location_area: '',
      discounts: '',
      restrictions: '',
      price: '',
      maxParticipants: '',
      description: '',
      rules: '',
    })
    setPreviewImages([])
    if (useSupabase) {
      try {
        const updatePayload = toDbEvent(editFormData, previewImages.length > 0 ? previewImages : [jazzCover])
        updatePayload.interested = originalEvent?.interested ?? 0
        const { error } = await supabase
          .from('events')
          .update(updatePayload)
          .eq('id', editingEventId)
          .eq('owner_token', ownerToken)
        if (error) throw error
      } catch (err) {
        alert('Ошибка при сохранении изменений: ' + err.message)
      }
    }
    setCreateModalOpen(false)
  }

  const handleDeleteClick = (id) => {
    setDeleteConfirmId(id)
  }

  const handleDeleteConfirm = async () => {
    if (!deleteConfirmId) return
    const eventToDelete = events.find((ev) => ev.id === deleteConfirmId)
    if (useSupabase && eventToDelete?.ownerToken !== ownerToken) {
      alert('Удалять событие может только его владелец')
      setDeleteConfirmId(null)
      return
    }
    setEvents((prev) => prev.filter((ev) => ev.id !== deleteConfirmId))
    setInterestedCounts((prev) => {
      const next = { ...prev }
      delete next[deleteConfirmId]
      return next
    })
    setGoingTo((prev) => {
      const next = new Set(prev)
      next.delete(deleteConfirmId)
      return next
    })
    setComments((prev) => {
      const next = { ...prev }
      delete next[deleteConfirmId]
      return next
    })
    if (useSupabase) {
      await runCloud(async () => {
        await supabase.from('events').delete().eq('id', deleteConfirmId).eq('owner_token', ownerToken)
      })
    }
    setDeleteConfirmId(null)
  }

  const event = events.find((e) => e.id === modalId)
  const eventComments = comments[modalId] || []

  const lightboxEvent = lightboxEventId ? events.find((e) => e.id === lightboxEventId) : null
  const lightboxImages = lightboxEvent?.images || []
  useEffect(() => {
  if (!lightboxOpen) return
  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      closeLightbox()
    } else if (e.key === 'ArrowLeft') {
      prevLightboxImage()
    } else if (e.key === 'ArrowRight') {
      nextLightboxImage()
    }
  }
  document.addEventListener('keydown', handleKeyDown)
  return () => document.removeEventListener('keydown', handleKeyDown)
}, [lightboxOpen, lightboxImages.length])
  return (
    <div className="min-h-screen bg-gray-900 text-gray-100" onClick={() => { setMenu(null); setIsMoreCategoriesOpen(false) }}>
      <div className="max-w-6xl mx-auto px-4 py-8">
        <header className="mb-10 text-center">
          <h1 className="text-4xl md:text-6xl font-bold text-white tracking-tight">
            Афиша Рыбинска
          </h1>
          <p className="mt-2 text-gray-400">
            Все события города в одном месте — найди компанию на вечер
          </p>
        </header>

        <div className="flex flex-wrap justify-between items-center gap-4 mb-8">
          <div className="flex flex-wrap gap-3">
            <button
              key="Все"
              onClick={() => { setActiveCategory('Все'); setIsMoreCategoriesOpen(false) }}
              className={`px-5 py-2 rounded-full text-sm font-medium transition-all ${
                activeCategory === 'Все'
                  ? 'bg-purple-600 text-white shadow-lg shadow-purple-500/30'
                  : 'bg-gray-800 text-gray-300 hover:bg-gray-700 hover:text-white border border-gray-700'
              }`}
            >
              Все
            </button>
            {CATEGORIES.slice(1, 6).map((cat) => (
              <button
                key={cat}
                onClick={() => { setActiveCategory(cat); setIsMoreCategoriesOpen(false) }}
                className={`px-5 py-2 rounded-full text-sm font-medium transition-all ${
                  activeCategory === cat
                    ? cat === 'От людей'
                      ? 'bg-orange-500 text-white shadow-lg shadow-orange-500/30'
                      : 'bg-purple-600 text-white shadow-lg shadow-purple-500/30'
                    : 'bg-gray-800 text-gray-300 hover:bg-gray-700 hover:text-white border border-gray-700'
                }`}
              >
                {cat}
              </button>
            ))}
            <div className="relative" ref={moreRef}>
              <button
                onClick={(e) => { e.stopPropagation(); setIsMoreCategoriesOpen(prev => !prev) }}
                className={`px-5 py-2 rounded-full text-sm font-medium transition-all ${
                  isExtraCategory
                    ? 'bg-purple-600 text-white border-purple-500/50'
                    : 'bg-gray-800 text-gray-300 hover:bg-gray-700 hover:text-white border border-gray-700'
                }`}
              >
                {isExtraCategory ? `Ещё: ${activeCategory} ▾` : 'Ещё ▾'}
              </button>
              {isMoreCategoriesOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 mt-2 w-48 bg-gray-800 border border-gray-700 rounded-xl shadow-xl z-50 py-1"
                >
                  {extraCategories.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => { setActiveCategory(cat); setIsMoreCategoriesOpen(false) }}
                      className={`w-full text-left px-4 py-2 text-sm transition-colors ${
                        activeCategory === cat
                          ? 'bg-purple-600/30 text-white'
                          : 'text-gray-300 hover:bg-gray-700 hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
          </div>
        </div>
        <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Поиск по названию или месту…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-64 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
            />
            <button
              onClick={() => {
                setEditingEventId(null)
                setEditFormData(null)
                resetCreateForm()
                setCreateModalOpen(true)
              }}
              className="px-6 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-semibold transition-colors shadow-lg shadow-purple-500/30 whitespace-nowrap"
            >
              <span>+</span> Добавить событие
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredEvents.map((event) => (
            <article
              key={event.id}
              onClick={() => openModal(event.id)}
              className="flex flex-col h-full bg-gray-800 rounded-xl overflow-hidden border border-gray-700 hover:border-purple-500/50 transition-all group cursor-pointer"
            >
              <div className="relative h-48 overflow-hidden bg-gradient-to-br from-purple-900/50 via-gray-900/50 to-purple-900/50">
                {!event.images?.[0] || brokenImages.has(event.id) ? (
                  <FallbackCover className="z-0" />
                ) : (
                  <img
                    src={event.images[0]}
                    alt={event.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 z-0 cursor-pointer"
                    onError={(e) => handleImageError(e, event.id)}
                    onClick={(e) => {
                      e.stopPropagation()
                      openLightbox(event.id, 0)
                    }}
                  />
                )}
                <div className="absolute inset-0 bg-black/40 group-hover:bg-black/20 transition-all" />
                <span
                  className={`absolute top-3 left-3 z-10 px-2 py-1 rounded text-xs font-semibold text-white backdrop-blur ${
                    event.category === 'От людей'
                      ? 'bg-orange-500/90 shadow-lg shadow-orange-500/30'
                      : 'bg-purple-600/90'
                  }`}
                >
                  {event.category === 'Другое' && event.customCategory
                    ? event.customCategory
                    : event.category}
                </span>
                {event.ownerToken && event.ownerToken === ownerToken && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      if (event.ownerToken === ownerToken) {
                        setMenu({ id: event.id, x: e.clientX, y: e.clientY + 8 })
                      }
                    }}
                    className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-black/50 backdrop-blur-sm text-white text-[12px] flex items-center justify-center hover:bg-black/70 transition-colors active:bg-black/80"
                    aria-label="Еще действия"
                  >
                    ⋮
                  </button>
                )}
              </div>
              <div className="p-5 flex flex-col flex-1">
                <h2 className="text-xl font-bold text-white mb-1">{event.title}</h2>
                <p className="text-gray-400 text-sm mb-3">{formatEventDate(event)}</p>
                {event.location_area && event.location_area !== 'Рыбинск' && (
                  <div className="mb-2">
                    <span className="inline-block mb-2 text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-900/50 text-amber-200 border border-amber-700/50 uppercase tracking-wider">
                      {event.location_area}
                    </span>
                  </div>
                )}
                {event.venue_name && event.place && isSameOrContained(event.venue_name, event.place) ? (
                  <p className="text-sm font-medium text-gray-300 mb-4">
                    {pickPrimaryVenue(event.venue_name, event.place)}
                  </p>
                ) : (
                  <>
                    {event.venue_name && (
                      <p className="text-sm font-medium text-gray-300">{event.venue_name}</p>
                    )}
                    <p className="text-gray-300 text-sm mb-4">{event.place}</p>
                  </>
                )}
                {event.maxParticipants && (
                  <div className="mb-3">
                    <div className="flex justify-between text-xs text-gray-400 mb-1">
                      <span>Идут:</span>
                      <span>
                        {interestedCounts[event.id] || 0} из {event.maxParticipants}
                      </span>
                    </div>
                    <div className="w-full bg-gray-700 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-purple-500"
                        style={{
                          width:
                            Math.min(
                              ((interestedCounts[event.id] || 0) /
                                event.maxParticipants) *
                                100,
                              100
                            ) + '%',
                        }}
                      />
                    </div>
                  </div>
                )}
                <div className="mt-auto pt-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={(e) => handleInterested(event.id, e)}
                      disabled={
                        event.maxParticipants &&
                        !goingTo.has(event.id) &&
                        (interestedCounts[event.id] || 0) >= event.maxParticipants
                      }
                      className={`w-[132px] h-9 rounded-lg text-xs font-medium whitespace-nowrap flex items-center justify-center shrink-0 transition-colors border ${
                        goingTo.has(event.id)
                          ? 'bg-purple-600 text-white hover:bg-purple-500 border-purple-400/50 shadow-lg shadow-purple-500/30'
                          : event.maxParticipants &&
                            (interestedCounts[event.id] || 0) >=
                              event.maxParticipants
                          ? 'bg-gray-600 text-gray-500 cursor-not-allowed border border-transparent'
                          : 'bg-gray-700 hover:bg-purple-600 text-white border-transparent hover:border-purple-400'
                      }`}
                    >
                      {goingTo.has(event.id)
                        ? 'Вы идете ✓'
                        : event.maxParticipants &&
                          (interestedCounts[event.id] || 0) >=
                            event.maxParticipants
                          ? 'Мест нет'
                          : 'Хочу пойти'}
                    </button>
                  </div>
                  <span className="text-sm text-gray-400 font-mono">
                    {interestedCounts[event.id] || 0} желающих
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>

        {menu && events.find((e) => e.id === menu.id)?.ownerToken === ownerToken && (
          <div
            className="fixed z-50 bg-gray-800 border border-gray-700 rounded-lg shadow-2xl min-w-[150px] overflow-hidden"
            style={{ left: menu.x, top: menu.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {events.find((e) => e.id === menu.id)?.ownerToken === ownerToken && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setMenu(null)
                    handleEditClick(menu.id)
                  }}
                  className="w-full text-left px-3 py-2 text-gray-200 text-sm hover:bg-gray-700 transition-colors"
                >
                  Редактировать
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setMenu(null)
                    handleDeleteClick(menu.id)
                  }}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-red-900/30 hover:text-red-400 transition-colors"
                >
                  Удалить
                </button>
              </>
            )}
          </div>
        )}

        {modalId && event && (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6"
            onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal() }}
          >
            <div
              className="bg-gray-800 rounded-2xl border border-gray-700 max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col relative shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={closeModal}
                className="absolute top-4 right-4 text-gray-400 hover:text-white z-10 text-2xl leading-none"
              >
                ×
              </button>

              <div className="relative h-64 bg-gray-900">
                {!event.images?.[currentImageIndex] || brokenImages.has(event.id) ? (
                  <FallbackCover className="z-0" />
                ) : (
                  <img
                    src={event.images[currentImageIndex]}
                    alt={event.title}
                    className="w-full h-full object-contain cursor-pointer hover:scale-105 transition-transform duration-300"
                    onClick={() => openLightbox(modalId, currentImageIndex)}
                    onError={(e) => handleImageError(e, event.id)}
                  />
                )}
                <div className="absolute inset-0 bg-black/20" />
                <div className="absolute bottom-2 left-2 right-2 p-2 flex gap-2 overflow-x-auto pb-4">
                  {event.images.map((img, i) => (
                    <img
                      key={i}
                      src={img}
                      alt=""
                      className={`h-12 w-12 rounded object-cover border-2 cursor-pointer transition-all ${
                        currentImageIndex === i
                          ? 'border-purple-500 bg-gray-700'
                          : 'border-transparent hover:border-gray-500'
                      }`}
                      onClick={() => setCurrentImageIndex(i)}
                      onError={(e) => (e.target.style.display = 'none')}
                    />
                  ))}
                </div>
              </div>
              <div className="p-6 overflow-y-auto flex-1">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <span
                      className={`inline-block px-2.5 py-1 rounded text-[10px] font-semibold uppercase tracking-wider text-white ${
                        event.category === 'От людей'
                          ? 'bg-orange-500/90'
                          : 'bg-purple-600'
                      }`}
                    >
                      {event.category === 'Другое' && event.customCategory
                        ? event.customCategory
                        : event.category}
                    </span>
                    <h2 className="text-2xl font-bold text-white mt-1">{event.title}</h2>
                  </div>
                  <button
                    onClick={() => handleInterested(event.id)}
                    disabled={
                      event.maxParticipants &&
                      !goingTo.has(event.id) &&
                      (interestedCounts[event.id] || 0) >= event.maxParticipants
                    }
                    className={`w-[132px] h-9 rounded-lg text-xs font-medium whitespace-nowrap flex items-center justify-center shrink-0 transition-colors border ${
                      goingTo.has(event.id)
                        ? 'bg-purple-600 hover:bg-purple-500 text-white border-purple-400/50 shadow-lg shadow-purple-500/30'
                        : event.maxParticipants &&
                          (interestedCounts[event.id] || 0) >=
                            event.maxParticipants
                        ? 'bg-gray-600 text-gray-500 cursor-not-allowed border border-transparent'
                        : 'bg-gray-700 hover:bg-purple-600 text-white border-transparent hover:border-purple-400'
                    }`}
                  >
                    {goingTo.has(event.id)
                      ? 'Вы идете ✓'
                      : event.maxParticipants &&
                        (interestedCounts[event.id] || 0) >=
                          event.maxParticipants
                        ? 'Мест нет'
                        : 'Хочу пойти'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 text-sm text-gray-400">
                  <div>
                    <span className="block text-white font-medium mb-1">Дата</span>
                    {formatEventDate(event)}
                  </div>
                  <div>
                    <span className="block text-white font-medium mb-1">Место</span>
                    {event.place}
                  </div>
                  <div>
                    <span className="block text-white font-medium mb-1">Цена</span>
                    {event.price}
                  </div>
                </div>
                <div className="mb-6">
                  {event.location_area && event.location_area !== 'Рыбинск' && (
                    <span className="inline-block mb-2 text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-900/50 text-amber-200 border border-amber-700/50 uppercase tracking-wider">
                      {event.location_area}
                    </span>
                  )}
                  {event.venue_name && event.address && isSameOrContained(event.venue_name, event.address) ? (
                    <>
                      <span className="block text-white font-semibold mb-1">Место проведения</span>
                      <p className="text-gray-300 leading-relaxed">
                        {pickPrimaryVenue(event.venue_name, event.address)}
                      </p>
                    </>
                  ) : (
                    <>
                      {event.venue_name && (
                        <>
                          <span className="block text-white font-semibold mb-1">Место проведения</span>
                          <p className="text-gray-300 leading-relaxed">{event.venue_name}</p>
                        </>
                      )}
                      <span className="block text-white font-semibold mb-2">Адрес</span>
                      <p className="text-gray-300 leading-relaxed">{event.address}</p>
                    </>
                  )}
                </div>

                {event.discounts && (
                  <div className="mb-6">
                    <span className="block text-white font-semibold mb-1">Скидки и условия</span>
                    <p className="text-gray-300 leading-relaxed">{event.discounts}</p>
                  </div>
                )}

                {event.restrictions && (
                  <div className="mb-6">
                    <span className="block text-white font-semibold mb-1">Ограничения</span>
                    <p className="text-gray-300 leading-relaxed">{event.restrictions}</p>
                  </div>
                )}

                <div className="mb-6">
                  <h3 className="text-white font-semibold mb-3">Описание</h3>
                  <p className="text-gray-300 leading-relaxed">{event.description}</p>
                </div>

                <div className="mb-6">
                  <h3 className="text-white font-semibold mb-3">Правила и детали</h3>
                  <div className="space-y-2">
                    {event.rules.map((rule, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-2 text-gray-300 text-sm"
                      >
                        <span className="text-purple-400 shrink-0">✓</span>
                        {rule}
                      </div>
                    ))}
                  </div>
                </div>

                {event.maxParticipants && (
                  <div className="mb-6">
                    <span className="block text-white font-semibold mb-2">Лимит мест</span>
                    <p className="text-gray-300">
                      {interestedCounts[event.id] || 0} из {event.maxParticipants} человек
                    </p>
                  </div>
                )}
                <div className="border-t border-gray-700 pt-6">
                  <h3 className="text-white font-semibold mb-4">
                    Комментарии
                  </h3>
                  <div className="space-y-3 mb-6 max-h-64 overflow-y-auto pr-2">
                    {eventComments.length === 0 ? (
                      <p className="text-gray-500 text-sm italic">
                        Пока нет комментариев. Будь первым!
                      </p>
                    ) : (
                      eventComments.map((c) => (
                        <div
                          key={c.id}
                          className="bg-gray-900/50 rounded-lg p-3 border border-gray-700/50"
                        >
                          <div className="flex justify-between mb-1">
                            <span className="text-white font-semibold text-sm">
                              {c.name}
                            </span>
                            <span className="text-xs text-gray-500">{c.time}</span>
                          </div>
                          <p className="text-gray-300 text-sm">{c.text}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="space-y-3">
                    <input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Ваше имя"
                      className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                    />
                    <textarea
                      value={newText}
                      onChange={(e) => setNewText(e.target.value)}
                      rows={2}
                      placeholder="Сообщение"
                      className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                    />
                    <button
                      onClick={() => handleAddComment(event.id)}
                      disabled={!newName.trim() || !newText.trim()}
                      className="w-full py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm"
                    >
                      Отправить
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {lightboxOpen && lightboxEvent && (
          <div
            className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4 md:p-6"
            onMouseDown={(e) => { if (e.target === e.currentTarget) closeLightbox() }}
            role="dialog"
            aria-modal="true"
            aria-label="Просмотр фотографии"
          >
            <button
              onClick={closeLightbox}
              className="absolute top-4 right-4 z-40 text-gray-400 hover:text-white text-2xl leading-none"
              aria-label="Закрыть"
            >
              ×
            </button>
            {lightboxImages.length > 1 && (
              <>
                <button
                  onClick={(e) => { e.stopPropagation(); prevLightboxImage() }}
                  className="absolute left-4 top-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-black/60 backdrop-blur-sm text-white text-xl flex items-center justify-center hover:bg-black/80 transition-colors"
                  aria-label="Предыдущее изображение"
                >
                  ‹
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); nextLightboxImage() }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-black/60 backdrop-blur-sm text-white text-xl flex items-center justify-center hover:bg-black/80 transition-colors"
                  aria-label="Следующее изображение"
                >
                  ›
                </button>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-sm text-xs text-white font-mono border border-white/20">
                  {lightboxImageIndex + 1} / {lightboxImages.length}
                </div>
              </>
            )}
            <div
              className="relative z-10 flex items-center justify-center max-w-3xl max-h-[80vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {!lightboxImages[lightboxImageIndex] ? (
                <div className="flex flex-col items-center justify-center w-full max-w-3xl max-h-[80vh] rounded-xl bg-gray-900 border border-gray-700 text-gray-500 text-sm">
                  Изображение недоступно
                </div>
              ) : (
                <img
                  src={lightboxImages[lightboxImageIndex]}
                  alt={lightboxEvent.title}
                  className="max-w-3xl max-h-[80vh] object-contain rounded-xl border border-white/10 shadow-2xl bg-black"
                  onError={(e) => (e.target.style.display = 'none')}
                />
              )}
            </div>
          </div>
        )}
        {confirmModal && (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6"
            onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmModal(null) }}
          >
            <div
              className="bg-gray-800 rounded-2xl border border-gray-700 max-w-md w-full p-8 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-xl font-bold text-white mb-4">
                Наложение по времени
              </h2>
              <p className="text-gray-300 mb-6 leading-relaxed">
                Вы уже откликнулись на мероприятие{" "}
                <span className="text-white font-semibold">
                  "{events.find((e) => e.id === confirmModal.conflictId)?.title}"
                </span>{" "}
                в это же время. Уверены, что хотите пойти на оба?
              </p>
              <div className="flex gap-3">
                <button
                  onClick={handleConfirmInterested}
                  className="flex-1 py-3 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-medium transition-colors shadow-lg shadow-purple-500/30"
                >
                  Да, пойду на оба
                </button>
                <button
                  onClick={() => setConfirmModal(null)}
                  className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg font-medium transition-colors"
                >
                  Отмена
                </button>
              </div>
            </div>
          </div>
        )}
        {createModalOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6"
            onMouseDown={(e) => { if (e.target === e.currentTarget) { resetCreateForm(); setEditingEventId(null); setEditFormData(null); setCreateModalOpen(false) } }}
          >
            <div
              className="bg-gray-800 rounded-2xl border border-gray-700 max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => { resetCreateForm(); setEditingEventId(null); setEditFormData(null); setCreateModalOpen(false) }}
                className="absolute top-4 right-4 text-gray-400 hover:text-white z-10 text-2xl leading-none"
              >
                ×
              </button>
              <h2 className="text-2xl font-bold text-white mb-6">Новое событие</h2>
              <form onSubmit={(e) => (editingEventId ? handleSaveEdit(e) : handleAddEvent(e))} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Название события
                  </label>
                  <input
                    value={editingEventId ? editFormData?.title || '' : formData.title}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, title: e.target.value })
                      } else {
                        setFormData({ ...formData, title: e.target.value })
                      }
                    }}
                    placeholder="Концерт группы «Звери»"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Категория
                  </label>
                  <select
                    value={editingEventId ? editFormData?.category : formData.category}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, category: e.target.value })
                      } else {
                        setFormData({ ...formData, category: e.target.value })
                      }
                    }}
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  >
                    {CATEGORIES.filter((c) => c !== 'Все').map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-1">
                      Дата
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={dateSegments.day}
                        onChange={(e) => handleDateSegmentChange('day', e.target.value)}
                        className="w-1/3 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(d => {
                          const val = String(d).padStart(2, '0')
                          return <option key={val} value={val}>{val}</option>
                        })}
                      </select>
                      <select
                        value={dateSegments.month}
                        onChange={(e) => handleDateSegmentChange('month', e.target.value)}
                        className="w-1/3 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                      >
                        {MONTHS.map((m, i) => {
                          const val = String(i + 1).padStart(2, '0')
                          return <option key={val} value={val}>{m}</option>
                        })}
                      </select>
                      <select
                        value={dateSegments.year}
                        onChange={(e) => handleDateSegmentChange('year', e.target.value)}
                        className="w-1/3 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                      >
                        {[2026, 2027].map(y => (
                          <option key={y} value={String(y)}>{y}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-1">
                      Время
                    </label>
                    <div className="flex gap-2 items-end">
                      <select
                        value={timeSegments.hours}
                        onChange={(e) => handleTimeSegmentChange('hours', e.target.value)}
                        className="w-1/2 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                      >
                        {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map(h => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                      <span className="text-gray-400 text-sm mx-1">:</span>
                      <select
                        value={timeSegments.minutes}
                        onChange={(e) => handleTimeSegmentChange('minutes', e.target.value)}
                        className="w-1/2 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                      >
                        {[0, 15, 30, 45].map(m => (
                          <option key={m} value={String(m).padStart(2, '0')}>
                            {String(m).padStart(2, '0')}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Место проведения
                  </label>
                  <input
                    value={editingEventId ? editFormData?.place : formData.place}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, place: e.target.value })
                      } else {
                        setFormData({ ...formData, place: e.target.value })
                      }
                    }}
                    placeholder="Бар «Кораблик»"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Адрес в Рыбинске
                  </label>
                  <input
                    value={editingEventId ? editFormData?.address : formData.address}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, address: e.target.value })
                      } else {
                        setFormData({ ...formData, address: e.target.value })
                      }
                    }}
                    placeholder="Волжская набережная, 15"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Название зала или площадки
                  </label>
                  <input
                    value={editingEventId ? editFormData?.venue_name : formData.venue_name}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, venue_name: e.target.value })
                      } else {
                        setFormData({ ...formData, venue_name: e.target.value })
                      }
                    }}
                    placeholder="Например, «Гнездо», «Бородино» или открытая площадка"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Район / локация
                  </label>
                  <select
                    value={editingEventId ? editFormData?.location_area : formData.location_area}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, location_area: e.target.value })
                      } else {
                        setFormData({ ...formData, location_area: e.target.value })
                      }
                    }}
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  >
                    <option value="">Рыбинск (по умолчанию)</option>
                    <option value="Дёмино">Дёмино</option>
                    <option value="Кстово">Кстово</option>
                    <option value="Коприно">Коприно</option>
                    <option value="Рыбинский район">Рыбинский район</option>
                    {(() => {
                      const val = editingEventId ? editFormData?.location_area : formData.location_area
                      const known = ['', 'Дёмино', 'Кстово', 'Коприно', 'Рыбинский район']
                      if (val && !known.includes(val)) {
                        return <option key="custom-location" value={val}>{val}</option>
                      }
                      return null
                    })()}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Скидки и условия
                  </label>
                  <textarea
                    value={editingEventId ? editFormData?.discounts : formData.discounts}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, discounts: e.target.value })
                      } else {
                        setFormData({ ...formData, discounts: e.target.value })
                      }
                    }}
                    rows={2}
                    placeholder="Например, студентам и пенсионерам — скидка 20%"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Ограничения
                  </label>
                  <textarea
                    value={editingEventId ? editFormData?.restrictions : formData.restrictions}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, restrictions: e.target.value })
                      } else {
                        setFormData({ ...formData, restrictions: e.target.value })
                      }
                    }}
                    rows={2}
                    placeholder="Например, 18+, запись обязательна, дресс-код: casual"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Цена входа
                  </label>
                  <input
                    value={editingEventId ? editFormData?.price : formData.price}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, price: e.target.value })
                      } else {
                        setFormData({ ...formData, price: e.target.value })
                      }
                    }}
                    placeholder="500 ₽ или Бесплатно"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Лимит мест (оставьте пустым для безлимита)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={editingEventId ? editFormData?.maxParticipants : formData.maxParticipants}
                    onChange={(e) => {
                      const val = e.target.value
                      if (val === '') {
                        if (editingEventId) {
                          setEditFormData({ ...editFormData, maxParticipants: '' })
                        } else {
                          setFormData({ ...formData, maxParticipants: '' })
                        }
                      } else {
                        const clamped = Math.max(1, Number(val) || 1)
                        if (editingEventId) {
                          setEditFormData({ ...editFormData, maxParticipants: String(clamped) })
                        } else {
                          setFormData({ ...formData, maxParticipants: String(clamped) })
                        }
                      }
                    }}
                    placeholder="10"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Описание
                  </label>
                  <textarea
                    value={editingEventId ? editFormData?.description : formData.description}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, description: e.target.value })
                      } else {
                        setFormData({ ...formData, description: e.target.value })
                      }
                    }}
                    rows={3}
                    placeholder="Расскажите о событии подробнее..."
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Правила и детали (каждое с новой строки)
                  </label>
                  <textarea
                    value={editingEventId ? editFormData?.rules : formData.rules}
                    onChange={(e) => {
                      if (editingEventId) {
                        setEditFormData({ ...editFormData, rules: e.target.value })
                      } else {
                        setFormData({ ...formData, rules: e.target.value })
                      }
                    }}
                    rows={3}
                    placeholder="Возраст 18+ Запись обязательна Дресс-код: casual"
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Фотографии (до 3 шт.)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleImageChange}
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-gray-400 focus:ring-2 focus:ring-purple-500 outline-none text-sm cursor-pointer"
                  />
                  {previewImages.length > 0 && (
                    <div className="mt-2 flex gap-2">
                      {previewImages.map((img, i) => (
                        <img
                          key={i}
                          src={img}
                          alt="Preview"
                          className="w-16 h-16 rounded object-cover border border-gray-600"
                        />
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="submit"
                  className="w-full py-3 mt-4 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-semibold transition-colors shadow-lg shadow-purple-500/30"
                >
                  {editingEventId ? 'Сохранить изменения' : 'Создать событие'}
                </button>
              </form>
            </div>
          </div>
        )}

        {deleteConfirmId && (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6"
            onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteConfirmId(null) }}
          >
            <div
              className="bg-gray-800 rounded-2xl border border-gray-700 max-w-md w-full p-8 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-xl font-bold text-white mb-4">
                Удалить событие
              </h2>
              <p className="text-gray-300 mb-6 leading-relaxed">
                Вы уверены, что хотите удалить это событие? Это действие необратимо.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={handleDeleteConfirm}
                  className="flex-1 py-3 bg-red-600 hover:bg-red-500 text-white rounded-lg font-medium transition-colors shadow-lg shadow-red-500/30"
                >
                  Удалить
                </button>
                <button
                  onClick={() => setDeleteConfirmId(null)}
                  className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg font-medium transition-colors"
                >
                  Отмена
                </button>
              </div>
            </div>
          </div>
        )}

        <footer className="mt-12 pt-6 border-t border-gray-800 text-center">
          <p className="text-xs text-gray-500">Афиша Рыбинска • 2026</p>
        </footer>
      </div>
    </div>
  )
}

export default App