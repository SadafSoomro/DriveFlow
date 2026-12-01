import React, { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Phone, PhoneOff } from 'lucide-react'
import { api } from './api'

const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }]
function gatherIce(peer) {
  return new Promise((resolve, reject) => {
    function check() {
      if (peer.iceGatheringState === 'complete') finish()
    }
    function finish(error) {
      clearTimeout(timer)
      peer.removeEventListener('icegatheringstatechange', check)
      if (error) reject(error)
      else resolve()
    }
    const timer = setTimeout(() => finish(new Error('The audio connection took too long to prepare. Try again.')), 9000)
    peer.addEventListener('icegatheringstatechange', check)
    check()
  })
}

export function BookingVoiceCall({ path, vendor }) {
  const [call, setCall] = useState(null)
  const [phase, setPhase] = useState('')
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState('')
  const session = useRef(null)
  const audio = useRef(null)
  const caller = vendor ? 'vendor' : 'customer'
  const supported = Boolean(window.RTCPeerConnection && navigator.mediaDevices?.getUserMedia)

  useEffect(() => {
    let stopped = false
    let timer
    async function poll() {
      const callId = session.current?.id
      try {
        const { call: current } = await api(path, { signal: AbortSignal.timeout(5000) })
        if (stopped || callId !== session.current?.id) return
        setCall(current)
        const active = session.current
        if (!active?.id) return
        if (!current || active.id !== current.id) {
          active.close()
          setPhase('')
        } else if (current.answer && current.caller === caller && !active.peer.remoteDescription) {
          await active.peer.setRemoteDescription({ type: 'answer', sdp: current.answer })
        }
      } catch (failure) {
        if (!stopped && failure.status === 404) {
          session.current?.close()
          setCall(null)
          setPhase('')
          stopped = true
          return
        }
      } finally {
        if (!stopped) timer = setTimeout(poll, 1800)
      }
    }
    timer = setTimeout(poll, 0)
    return () => {
      stopped = true
      clearTimeout(timer)
      const active = session.current
      active?.close()
      if (active?.id) api(path, { method: 'POST', body: { action: 'end', id: active.id } }).catch(() => {})
    }
  }, [path, caller])

  async function connect(incoming) {
    if (session.current) return
    setError('')
    setMuted(false)
    setPhase('Preparing microphone…')
    const active = {
      close() {
        if (session.current === active) session.current = null
        active.stream?.getTracks().forEach(track => track.stop())
        active.peer?.close()
      },
    }
    session.current = active
    try {
      active.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      if (session.current !== active) return active.close()
      const peer = active.peer = new RTCPeerConnection({ iceServers })
      active.stream.getTracks().forEach(track => peer.addTrack(track, active.stream))
      peer.ontrack = event => {
        if (audio.current) audio.current.srcObject = event.streams[0] || new MediaStream([event.track])
      }
      peer.onconnectionstatechange = () => {
        if (session.current !== active) return
        if (peer.connectionState === 'connected') setPhase('On call')
        if (peer.connectionState === 'failed') {
          active.close()
          setPhase('')
          setError('The audio connection failed. Check your network and try again.')
          if (active.id) api(path, { method: 'POST', body: { action: 'end', id: active.id } }).catch(() => {})
        }
      }
      if (incoming) await peer.setRemoteDescription({ type: 'offer', sdp: incoming.offer })
      await peer.setLocalDescription(await (incoming ? peer.createAnswer() : peer.createOffer()))
      await gatherIce(peer)
      const result = await api(path, { method: 'POST', body: { action: incoming ? 'answer' : 'offer', id: incoming?.id, sdp: peer.localDescription.sdp } })
      if (session.current !== active) {
        api(path,{ method:'POST', body:{ action:'end', id:result.id } }).catch(() => {})
        return
      }
      active.id = result.id
      setPhase(peer.connectionState === 'connected' ? 'On call' : incoming ? 'Connecting…' : 'Ringing…')
    } catch (failure) {
      active.close()
      setPhase('')
      setError(failure.name === 'NotAllowedError' ? 'Allow microphone access to make a call.' : failure.message)
    }
  }

  async function end(id) {
    session.current?.close()
    setPhase('')
    setCall(null)
    try {
      if (id) await api(path, { method: 'POST', body: { action: 'end', id } })
    } catch (failure) { if (failure.status !== 409) setError(failure.message) }
  }

  function toggleMute() {
    const next = !muted
    session.current?.stream?.getAudioTracks().forEach(track => { track.enabled = !next })
    setMuted(next)
  }

  const incoming = call && !call.answer && call.caller !== caller
  return <div className="booking-call">
    <audio ref={audio} autoPlay playsInline/>
    <div className="booking-call-actions">
      {phase ? <>
        <span role="status">{phase}</span>
        {phase === 'On call' && <button type="button" aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} onClick={toggleMute}>{muted ? <MicOff size={17}/> : <Mic size={17}/>}</button>}
        <button type="button" className="booking-call-end" aria-label="End call" onClick={() => end(session.current?.id)}><PhoneOff size={17}/></button>
      </> : incoming ? <>
        <span role="status">Incoming call</span>
        <button type="button" aria-label="Accept call" disabled={!supported} onClick={() => connect(call)}><Phone size={17}/></button>
        <button type="button" className="booking-call-end" aria-label="Decline call" onClick={() => end(call.id)}><PhoneOff size={17}/></button>
      </> : <button type="button" disabled={!supported || Boolean(call)} onClick={() => connect()}><Phone size={17}/> Voice call</button>}
    </div>
    {!supported && <small>Voice calls require a supported browser and HTTPS.</small>}
    {error && <small role="alert">{error}</small>}
  </div>
}
