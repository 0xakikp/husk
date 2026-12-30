//! PTY lifecycle, bounded input and one output reader per terminal.
//! Registry locks protect lookups only: a stalled tab cannot lock every tab.

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtyPair, PtySize};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter, State};

const INPUT_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_INPUT_BYTES: usize = 256 * 1024;
const INPUT_QUEUE_SIZE: usize = 32;
const MAX_PENDING_OUTPUT: usize = 1024 * 1024;
// Bound JSON/event/xterm queues even when the webview is slow or suspended.
// Credits return only after xterm has parsed the corresponding packet.
const MAX_OUTSTANDING_OUTPUT: usize = 256 * 1024;
const IO_POLL: Duration = Duration::from_millis(100);

/// Some monotonic clocks exclude laptop suspend. Either clock expiring cancels
/// queued input, so an overnight wake cannot replay yesterday's keystrokes.
#[derive(Clone, Copy)]
struct Deadline {
    instant: Instant,
    wall: SystemTime,
}
impl Deadline {
    fn after(duration: Duration) -> Self {
        Self {
            instant: Instant::now() + duration,
            wall: SystemTime::now() + duration,
        }
    }
    fn remaining(&self) -> Duration {
        self.instant.saturating_duration_since(Instant::now()).min(
            self.wall
                .duration_since(SystemTime::now())
                .unwrap_or_default(),
        )
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum SessionPhase {
    Running,
    Exited,
    Disconnected,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PtyStatus {
    state: SessionPhase,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}
impl PtyStatus {
    fn running() -> Self {
        Self {
            state: SessionPhase::Running,
            message: None,
        }
    }
    fn disconnected(message: impl Into<String>) -> Self {
        Self {
            state: SessionPhase::Disconnected,
            message: Some(message.into()),
        }
    }
}
#[derive(Clone, Debug, Serialize)]
pub struct PtyOutput {
    sequence: u64,
    bytes: Vec<u8>,
}
enum PtyEvent {
    Data(PtyOutput),
    Status(PtyStatus),
}
type EventSink = Arc<dyn Fn(PtyEvent) -> Result<(), String> + Send + Sync>;

#[derive(Default)]
struct OutputState {
    attached: bool,
    pending: VecDeque<Vec<u8>>,
    bytes: usize,
    sequence: u64,
    acknowledged: u64,
    outstanding: VecDeque<(u64, usize)>,
    outstanding_bytes: usize,
}
struct WriteRequest {
    data: Vec<u8>,
    deadline: Deadline,
    result: mpsc::SyncSender<Result<(), String>>,
}
struct PtySession {
    master: Mutex<Box<dyn MasterPty + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    writes: mpsc::SyncSender<WriteRequest>,
    status: Mutex<PtyStatus>,
    closed: AtomicBool,
    output: Mutex<OutputState>,
    attached: Condvar,
    emit: EventSink,
}
impl PtySession {
    fn status(&self) -> PtyStatus {
        self.status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
    fn set_status(&self, status: PtyStatus) {
        {
            let mut current = self.status.lock().unwrap_or_else(|e| e.into_inner());
            // A reader EOF racing child.wait must not replace a confirmed exit.
            if current.state == SessionPhase::Exited || *current == status {
                return;
            }
            *current = status.clone();
        }
        let output = self.output.lock().unwrap_or_else(|e| e.into_inner());
        if output.attached {
            let _ = (self.emit)(PtyEvent::Status(status));
        }
    }
    fn publish(&self, bytes: &[u8]) -> bool {
        let mut output = self.output.lock().unwrap_or_else(|e| e.into_inner());
        // Pause only this reader. Attached output is credit limited; startup
        // output is bounded separately until the frontend subscribes. Never
        // hold registry or input locks while waiting for the parser.
        while ((!output.attached && output.bytes + bytes.len() > MAX_PENDING_OUTPUT)
            || (output.attached
                && (output.bytes > 0
                    || output.outstanding_bytes + bytes.len() > MAX_OUTSTANDING_OUTPUT)))
            && !self.closed.load(Ordering::Acquire)
        {
            output = self
                .attached
                .wait_timeout(output, IO_POLL)
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
        if self.closed.load(Ordering::Acquire) {
            return false;
        }
        output.bytes += bytes.len();
        output.pending.push_back(bytes.to_vec());
        if let Err(error) = self.drain_output(&mut output) {
            drop(output);
            self.set_status(PtyStatus::disconnected(format!(
                "Terminal output delivery failed: {error}"
            )));
            return false;
        }
        true
    }
    /// Caller holds this session's output lock, never the global registry.
    fn drain_output(&self, output: &mut OutputState) -> Result<(), String> {
        while output.attached {
            let Some(bytes) = output.pending.front() else {
                break;
            };
            if output.outstanding_bytes + bytes.len() > MAX_OUTSTANDING_OUTPUT {
                break;
            }
            let sequence = output.sequence + 1;
            (self.emit)(PtyEvent::Data(PtyOutput {
                sequence,
                bytes: bytes.clone(),
            }))?;
            let bytes = output.pending.pop_front().unwrap();
            output.bytes -= bytes.len();
            output.sequence = sequence;
            output.outstanding_bytes += bytes.len();
            output.outstanding.push_back((sequence, bytes.len()));
        }
        Ok(())
    }
    fn acknowledge(&self, sequence: u64) -> Result<(), String> {
        let mut output = self.output.lock().unwrap_or_else(|e| e.into_inner());
        // Duplicates (including an IPC retry after wake) cannot grant credits
        // twice. Future/forged ACKs must never unlock unread output.
        if sequence <= output.acknowledged {
            return Ok(());
        }
        if sequence > output.sequence {
            return Err("Terminal output acknowledgement is ahead of the stream.".into());
        }
        while output
            .outstanding
            .front()
            .is_some_and(|(sent, _)| *sent <= sequence)
        {
            let (_, bytes) = output.outstanding.pop_front().unwrap();
            output.outstanding_bytes -= bytes;
        }
        output.acknowledged = sequence;
        let result = self.drain_output(&mut output);
        self.attached.notify_all();
        result
    }
    fn attach(&self) -> Result<PtyStatus, String> {
        let mut output = self.output.lock().unwrap_or_else(|e| e.into_inner());
        if !output.attached {
            output.attached = true;
        }
        // Attach never waits for a rendering ACK. Remaining startup packets
        // drain as credits arrive, in order ahead of subsequent reader bytes.
        self.drain_output(&mut output)?;
        self.attached.notify_all();
        Ok(self.status())
    }
    fn ensure_running(&self) -> Result<(), String> {
        let status = self.status();
        if self.closed.load(Ordering::Acquire) || status.state != SessionPhase::Running {
            return Err(status
                .message
                .unwrap_or_else(|| "The terminal is no longer connected.".into()));
        }
        Ok(())
    }
    fn enqueue(
        &self,
        data: Vec<u8>,
        deadline: Deadline,
    ) -> Result<mpsc::Receiver<Result<(), String>>, String> {
        self.ensure_running()?;
        if data.len() > MAX_INPUT_BYTES {
            return Err("Terminal input exceeds 256 KiB. Split the paste into smaller parts; nothing was sent.".into());
        }
        let (result, received) = mpsc::sync_channel(1);
        self.writes
            .try_send(WriteRequest {
                data,
                deadline,
                result,
            })
            .map_err(|error| match error {
                mpsc::TrySendError::Full(_) => {
                    "Terminal input is busy. This input was not sent or queued for later."
                        .to_string()
                }
                mpsc::TrySendError::Disconnected(_) => {
                    "Terminal input is unavailable. This input was not sent.".to_string()
                }
            })?;
        Ok(received)
    }
    fn close(&self) -> Result<(), String> {
        let exited = self.status().state == SessionPhase::Exited;
        self.closed.store(true, Ordering::Release);
        self.attached.notify_all();
        self.set_status(PtyStatus::disconnected("Terminal closed."));
        // Only explicit close/restart reaches this path, never status or wake.
        if !exited {
            self.killer
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .kill()
                .map_err(|error| format!("Could not stop the previous shell: {error}"))?;
        }
        Ok(())
    }
}

#[derive(Default)]
pub struct PtyState {
    sessions: Arc<Mutex<HashMap<u32, Arc<PtySession>>>>,
}
impl PtyState {
    fn session(&self, id: u32) -> Result<Arc<PtySession>, String> {
        self.sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&id)
            .cloned()
            .ok_or_else(|| "PTY session not found. Open a new terminal.".into())
    }
}
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

/// Unix fd clones share O_NONBLOCK. Both reader and writer handle WouldBlock.
/// The poll-only fd is separately owned to prevent fd-reuse races on close.
struct PtyIo {
    #[cfg(unix)]
    fd: std::os::fd::OwnedFd,
}
impl PtyIo {
    fn new(master: &dyn MasterPty) -> Result<Self, String> {
        #[cfg(unix)]
        {
            use std::os::fd::FromRawFd;
            let raw = master.as_raw_fd().ok_or("PTY descriptor is unavailable")?;
            // SAFETY: master owns a live fd; dup returns a separately owned fd.
            let duplicated = unsafe { libc::dup(raw) };
            if duplicated == -1 {
                return Err(io::Error::last_os_error().to_string());
            }
            let fd = unsafe { std::os::fd::OwnedFd::from_raw_fd(duplicated) };
            let flags = unsafe { libc::fcntl(duplicated, libc::F_GETFL) };
            if flags == -1
                || unsafe { libc::fcntl(duplicated, libc::F_SETFL, flags | libc::O_NONBLOCK) } == -1
            {
                return Err(io::Error::last_os_error().to_string());
            }
            if unsafe { libc::fcntl(duplicated, libc::F_SETFD, libc::FD_CLOEXEC) } == -1 {
                return Err(io::Error::last_os_error().to_string());
            }
            Ok(Self { fd })
        }
        #[cfg(not(unix))]
        {
            let _ = master;
            Ok(Self {})
        }
    }
    fn wait(&self, writable: bool, duration: Duration) -> io::Result<()> {
        #[cfg(unix)]
        {
            use std::os::fd::AsRawFd;
            let mut descriptor = libc::pollfd {
                fd: self.fd.as_raw_fd(),
                events: if writable {
                    libc::POLLOUT
                } else {
                    libc::POLLIN
                },
                revents: 0,
            };
            let result = unsafe {
                libc::poll(
                    &mut descriptor,
                    1,
                    (duration.as_millis().min(i32::MAX as u128) as i32).max(1),
                )
            };
            if result < 0 {
                return Err(io::Error::last_os_error());
            }
            if descriptor.revents & libc::POLLNVAL != 0 {
                return Err(io::Error::new(
                    io::ErrorKind::BrokenPipe,
                    "PTY descriptor closed",
                ));
            }
            Ok(())
        }
        #[cfg(not(unix))]
        {
            let _ = writable;
            thread::sleep(duration.min(IO_POLL));
            Ok(())
        }
    }
}

fn input_timeout() -> String {
    "Terminal input timed out. Some input may have been sent; remaining input was discarded and will not be replayed. Check the prompt before typing again.".into()
}
fn write_bounded(
    writer: &mut dyn Write,
    data: &[u8],
    deadline: Deadline,
    closed: &AtomicBool,
    mut wait: impl FnMut(Duration) -> io::Result<()>,
) -> Result<(), String> {
    let mut written = 0;
    loop {
        if closed.load(Ordering::Acquire) {
            return Err("Terminal closed. Remaining input was discarded.".into());
        }
        let remaining = deadline.remaining();
        if remaining.is_zero() {
            return Err(input_timeout());
        }
        let result = if written < data.len() {
            writer
                .write(&data[written..data.len().min(written + 4096)])
                .and_then(|count| {
                    if count == 0 {
                        return Err(io::Error::new(
                            io::ErrorKind::WriteZero,
                            "PTY accepted no input",
                        ));
                    }
                    written += count;
                    Ok(false)
                })
        } else {
            writer.flush().map(|_| true)
        };
        match result {
            Ok(true) => return Ok(()),
            Ok(false) => {}
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                if let Err(error) = wait(remaining.min(IO_POLL)) {
                    if error.kind() != io::ErrorKind::Interrupted {
                        return Err(format!(
                            "Terminal input failed: {error}. Remaining input was discarded."
                        ));
                    }
                }
            }
            Err(error) => {
                return Err(format!(
                    "Terminal input failed: {error}. Remaining input was discarded."
                ))
            }
        }
    }
}
fn await_write(
    received: mpsc::Receiver<Result<(), String>>,
    deadline: Deadline,
) -> Result<(), String> {
    loop {
        let remaining = deadline.remaining();
        if remaining.is_zero() {
            return Err(input_timeout());
        }
        match received.recv_timeout(remaining.min(IO_POLL)) {
            Ok(result) => return result,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err("Terminal input worker disconnected. Input was not retried.".into())
            }
        }
    }
}
fn read_stream(reader: &mut dyn Read, session: &PtySession, io: &PtyIo) {
    let mut buffer = [0u8; 8192];
    while !session.closed.load(Ordering::Acquire) {
        match reader.read(&mut buffer) {
            Ok(0) => {
                session.set_status(PtyStatus::disconnected(
                    "Terminal output ended; checking whether the shell exited.",
                ));
                return;
            }
            Ok(count) => {
                if !session.publish(&buffer[..count]) {
                    return;
                }
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                if let Err(error) = io.wait(false, IO_POLL) {
                    if error.kind() != io::ErrorKind::Interrupted {
                        session.set_status(PtyStatus::disconnected(format!(
                            "Terminal output failed: {error}"
                        )));
                        return;
                    }
                }
            }
            Err(error) => {
                session.set_status(PtyStatus::disconnected(format!(
                    "Terminal output failed: {error}"
                )));
                return;
            }
        }
    }
}

fn spawn_session(
    command: CommandBuilder,
    cols: u16,
    rows: u16,
    emit: EventSink,
) -> Result<Arc<PtySession>, String> {
    let PtyPair { master, slave } = native_pty_system()
        .openpty(PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())?;
    let io = Arc::new(PtyIo::new(master.as_ref())?);
    let mut reader = master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut writer = master.take_writer().map_err(|e| e.to_string())?;
    let mut child = slave.spawn_command(command).map_err(|e| e.to_string())?;
    drop(slave);
    let (writes, queued) = mpsc::sync_channel::<WriteRequest>(INPUT_QUEUE_SIZE);
    let session = Arc::new(PtySession {
        master: Mutex::new(master),
        killer: Mutex::new(child.clone_killer()),
        writes,
        status: Mutex::new(PtyStatus::running()),
        closed: AtomicBool::new(false),
        output: Mutex::new(OutputState::default()),
        attached: Condvar::new(),
        emit,
    });
    let input_session = Arc::downgrade(&session);
    let input_io = io.clone();
    thread::spawn(move || loop {
        let Some(session) = input_session.upgrade() else {
            break;
        };
        if session.closed.load(Ordering::Acquire) {
            break;
        }
        drop(session);
        let request = match queued.recv_timeout(IO_POLL) {
            Ok(request) => request,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        };
        let Some(session) = input_session.upgrade() else {
            break;
        };
        let result = session.ensure_running().and_then(|_| {
            write_bounded(
                writer.as_mut(),
                &request.data,
                request.deadline,
                &session.closed,
                |duration| input_io.wait(true, duration),
            )
        });
        let _ = request.result.send(result);
    });
    let reader_session = session.clone();
    thread::spawn(move || {
        read_stream(reader.as_mut(), &reader_session, &io);
    });
    let child_session = session.clone();
    thread::spawn(move || {
        let status = match child.wait() {
            Ok(exit) => PtyStatus {
                state: SessionPhase::Exited,
                message: Some(format!("Shell exited (code {}).", exit.exit_code())),
            },
            Err(error) => {
                PtyStatus::disconnected(format!("Could not determine shell status: {error}"))
            }
        };
        child_session.set_status(status);
    });
    Ok(session)
}

#[tauri::command]
pub async fn pty_spawn(
    app: AppHandle,
    state: State<'_, PtyState>,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
    shell_key: Option<String>,
) -> Result<u32, String> {
    let shell_key = crate::shell_init::checked_shell_key(shell_key)?;
    let sessions = state.sessions.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        let emit: EventSink = Arc::new(move |event| match event {
            PtyEvent::Data(bytes) => app
                .emit(&format!("pty://data/{id}"), bytes)
                .map_err(|e| e.to_string()),
            PtyEvent::Status(status) => app
                .emit(&format!("pty://exit/{id}"), status)
                .map_err(|e| e.to_string()),
        });
        let session = spawn_session(
            crate::shell_init::build_command(cwd, shell_key.as_deref())?,
            cols,
            rows,
            emit,
        )?;
        sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id, session);
        Ok(id)
    })
    .await
    .map_err(|e| format!("Could not start terminal worker: {e}"))?
}
/// Subscribe in JS first, then attach: initial prompt bytes cannot be lost.
#[tauri::command]
pub async fn pty_attach(state: State<'_, PtyState>, id: u32) -> Result<PtyStatus, String> {
    let session = state.session(id)?;
    tauri::async_runtime::spawn_blocking(move || session.attach())
        .await
        .map_err(|e| format!("Could not attach terminal: {e}"))?
}
/// ACKs are cumulative and idempotent. The output mutex and any pending event
/// drain stay off the native UI thread, including during a slow webview/wake.
#[tauri::command]
pub async fn pty_ack_output(
    state: State<'_, PtyState>,
    id: u32,
    sequence: u64,
) -> Result<(), String> {
    let session = state.session(id)?;
    tauri::async_runtime::spawn_blocking(move || session.acknowledge(sequence))
        .await
        .map_err(|e| format!("Could not acknowledge terminal output: {e}"))?
}
/// Read-only: never writes a probe, restarts a shell or kills work on wake.
#[tauri::command]
pub fn pty_status(state: State<'_, PtyState>, id: u32) -> PtyStatus {
    state
        .session(id)
        .map(|session| session.status())
        .unwrap_or_else(PtyStatus::disconnected)
}
#[tauri::command]
pub async fn pty_write(state: State<'_, PtyState>, id: u32, data: String) -> Result<(), String> {
    let session = state.session(id)?;
    let deadline = Deadline::after(INPUT_TIMEOUT);
    let received = session.enqueue(data.into_bytes(), deadline)?;
    tauri::async_runtime::spawn_blocking(move || await_write(received, deadline))
        .await
        .map_err(|e| format!("Terminal input worker failed: {e}"))?
}
#[tauri::command]
pub async fn pty_resize(
    state: State<'_, PtyState>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let session = state.session(id)?;
    tauri::async_runtime::spawn_blocking(move || {
        session.ensure_running()?;
        session
            .master
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .resize(PtySize {
                rows: rows.max(1),
                cols: cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Could not resize terminal: {e}"))?
}
#[tauri::command]
pub async fn pty_kill(state: State<'_, PtyState>, id: u32) -> Result<(), String> {
    let session = state
        .sessions
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&id)
        .cloned();
    if let Some(session) = session {
        tauri::async_runtime::spawn_blocking(move || session.close())
            .await
            .map_err(|e| format!("Could not close terminal: {e}"))??;
        // Retain the session on failure so explicit retry can still reach its
        // killer; never start a replacement while silently abandoning it.
        state
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id);
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Debug)]
    struct FakeKiller;
    impl ChildKiller for FakeKiller {
        fn kill(&mut self) -> io::Result<()> {
            Ok(())
        }
        fn clone_killer(&self) -> Box<dyn ChildKiller + Send + Sync> {
            Box::new(Self)
        }
    }
    #[cfg(unix)]
    fn fixture() -> (
        Arc<PtySession>,
        mpsc::Receiver<WriteRequest>,
        Box<dyn portable_pty::SlavePty + Send>,
        PtyIo,
        mpsc::Receiver<PtyEvent>,
    ) {
        // An isolated PTY only: no user's shell, startup file, cluster or host.
        let PtyPair { master, slave } = native_pty_system()
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .unwrap();
        let io = PtyIo::new(master.as_ref()).unwrap();
        let (writes, queued) = mpsc::sync_channel(INPUT_QUEUE_SIZE);
        let (events, received) = mpsc::channel();
        let session = Arc::new(PtySession {
            master: Mutex::new(master),
            killer: Mutex::new(Box::new(FakeKiller)),
            writes,
            status: Mutex::new(PtyStatus::running()),
            closed: AtomicBool::new(false),
            output: Mutex::new(OutputState::default()),
            attached: Condvar::new(),
                emit: Arc::new(move |event| events.send(event).map_err(|e| e.to_string())),
        });
        (session, queued, slave, io, received)
    }
    struct BlockedWriter;
    impl Write for BlockedWriter {
        fn write(&mut self, _: &[u8]) -> io::Result<usize> {
            Err(io::ErrorKind::WouldBlock.into())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn process_fixture() {
        if std::env::var("HUSK_PTY_FIXTURE").as_deref() != Ok("1") {
            return;
        }
        println!("HUSK_FIXTURE_PROMPT");
        io::stdout().flush().unwrap();
        let mut line = String::new();
        loop {
            line.clear();
            if io::stdin().read_line(&mut line).unwrap() == 0 || line.trim() == "exit" {
                break;
            }
            println!("HUSK_FIXTURE_ECHO:{}", line.trim());
            io::stdout().flush().unwrap();
        }
    }

    // ConPTY does not reliably relay nested Rust test-process stdio on GitHub's
    // Windows runners, so retain this end-to-end fixture for supported PTY hosts.
    #[cfg_attr(windows, ignore = "ConPTY nested test-process I/O is runner-dependent")]
    #[test]
    fn real_pty_startup_handshake_and_typing_work_without_any_shell_config() {
        let mut command = CommandBuilder::new(std::env::current_exe().unwrap());
        command.args([
            "--exact",
            "pty::tests::process_fixture",
            "--nocapture",
            "--test-threads=1",
        ]);
        command.env("HUSK_PTY_FIXTURE", "1");
        let (sent, events) = mpsc::channel();
        let session = spawn_session(
            command,
            80,
            24,
            Arc::new(move |event| sent.send(event).map_err(|e| e.to_string())),
        )
        .unwrap();
        struct Cleanup(Arc<PtySession>);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = self.0.close();
            }
        }
        let _cleanup = Cleanup(session.clone());
        let start = Instant::now();
        while session.output.lock().unwrap().bytes == 0 && start.elapsed() < Duration::from_secs(3)
        {
            thread::sleep(Duration::from_millis(10));
        }
        assert!(
            events.try_recv().is_err(),
            "no startup bytes are emitted before attachment"
        );
        assert_eq!(session.attach().unwrap().state, SessionPhase::Running);
        let wait_text = |needle: &str| {
            let deadline = Instant::now() + Duration::from_secs(3);
            let mut text = String::new();
            while !text.contains(needle) {
                match events
                    .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                    .unwrap()
                {
                    PtyEvent::Data(packet) => {
                        text.push_str(&String::from_utf8_lossy(&packet.bytes));
                        session.acknowledge(packet.sequence).unwrap();
                    }
                    PtyEvent::Status(status) => panic!("unexpected fixture status: {status:?}"),
                }
            }
        };
        wait_text("HUSK_FIXTURE_PROMPT");
        let deadline = Deadline::after(INPUT_TIMEOUT);
        let result = session.enqueue(b"hello\n".to_vec(), deadline).unwrap();
        await_write(result, deadline).unwrap();
        wait_text("HUSK_FIXTURE_ECHO:hello");
    }

    #[test]
    fn writes_expire_without_waiting_forever_or_replaying_after_suspend() {
        let closed = AtomicBool::new(false);
        let start = Instant::now();
        let result = write_bounded(
            &mut BlockedWriter,
            b"fixture",
            Deadline::after(Duration::from_millis(30)),
            &closed,
            |duration| {
                thread::sleep(duration);
                Ok(())
            },
        );
        assert!(result.unwrap_err().contains("will not be replayed"));
        assert!(start.elapsed() < Duration::from_secs(1));
        // Simulate a suspend-excluding monotonic clock: wall expiry still wins.
        let deadline = Deadline {
            instant: Instant::now() + Duration::from_secs(60),
            wall: SystemTime::now() - Duration::from_secs(1),
        };
        let mut writer = Vec::new();
        assert!(
            write_bounded(&mut writer, b"must not send", deadline, &closed, |_| Ok(())).is_err()
        );
        assert!(writer.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn stalled_input_does_not_hold_the_registry_or_other_sessions() {
        let (first, _queued, _slave, _io, _events) = fixture();
        let (second, _queued2, _slave2, _io2, _events2) = fixture();
        let state = PtyState::default();
        state.sessions.lock().unwrap().insert(1, first);
        state.sessions.lock().unwrap().insert(2, second);
        let session = state.session(1).unwrap();
        let (started, ready) = mpsc::channel();
        let worker = thread::spawn(move || {
            write_bounded(
                &mut BlockedWriter,
                b"fixture",
                Deadline::after(Duration::from_millis(100)),
                &session.closed,
                |duration| {
                    let _ = started.send(());
                    thread::sleep(duration);
                    Ok(())
                },
            )
        });
        ready.recv_timeout(Duration::from_secs(1)).unwrap();
        assert!(state.sessions.try_lock().is_ok());
        assert_eq!(state.session(2).unwrap().status(), PtyStatus::running());
        assert!(state
            .session(2)
            .unwrap()
            .enqueue(b"other".to_vec(), Deadline::after(INPUT_TIMEOUT))
            .is_ok());
        state
            .sessions
            .lock()
            .unwrap()
            .remove(&1)
            .unwrap()
            .close()
            .unwrap();
        assert!(worker.join().unwrap().is_err());
    }

    #[cfg(unix)]
    #[test]
    fn initial_prompt_and_exit_are_retained_until_attach_in_order() {
        let (session, _queued, _slave, _io, events) = fixture();
        assert!(session.publish(b"first"));
        assert!(session.publish(b" prompt"));
        session.set_status(PtyStatus {
            state: SessionPhase::Exited,
            message: Some("fixture exit".into()),
        });
        assert!(events.try_recv().is_err());
        assert_eq!(session.attach().unwrap().state, SessionPhase::Exited);
        match events.try_recv().unwrap() {
            PtyEvent::Data(packet) => assert_eq!(packet.bytes, b"first"),
            _ => panic!("expected data"),
        }
        match events.try_recv().unwrap() {
            PtyEvent::Data(packet) => assert_eq!(packet.bytes, b" prompt"),
            _ => panic!("expected data"),
        }
        session.attach().unwrap();
        assert!(events.try_recv().is_err());
        session.set_status(PtyStatus::disconnected("late reader EOF"));
        assert_eq!(session.status().state, SessionPhase::Exited);
    }

    #[cfg(unix)]
    #[test]
    fn interrupted_reads_keep_streaming_and_fatal_errors_are_not_shell_exits() {
        struct InterruptedReader(u8);
        impl Read for InterruptedReader {
            fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
                self.0 += 1;
                match self.0 {
                    1 => Err(io::ErrorKind::Interrupted.into()),
                    2 => {
                        buffer[..6].copy_from_slice(b"prompt");
                        Ok(6)
                    }
                    _ => Err(io::ErrorKind::BrokenPipe.into()),
                }
            }
        }
        let (session, _queued, _slave, io, events) = fixture();
        session.attach().unwrap();
        read_stream(&mut InterruptedReader(0), &session, &io);
        match events.try_recv().unwrap() {
            PtyEvent::Data(packet) => assert_eq!(packet.bytes, b"prompt"),
            _ => panic!("expected prompt after interruption"),
        }
        assert_eq!(session.status().state, SessionPhase::Disconnected);
        assert!(!session.closed.load(Ordering::Acquire));
    }

    #[cfg(unix)]
    #[test]
    fn queue_and_input_sizes_are_bounded_and_closed_ids_fail() {
        let (session, _queued, _slave, _io, _events) = fixture();
        assert!(session
            .enqueue(vec![0; MAX_INPUT_BYTES + 1], Deadline::after(INPUT_TIMEOUT))
            .is_err());
        for _ in 0..INPUT_QUEUE_SIZE {
            session
                .enqueue(vec![b'x'], Deadline::after(INPUT_TIMEOUT))
                .unwrap();
        }
        assert!(session
            .enqueue(vec![b'x'], Deadline::after(INPUT_TIMEOUT))
            .unwrap_err()
            .contains("not sent"));
        session.close().unwrap();
        assert!(session
            .enqueue(vec![b'x'], Deadline::after(INPUT_TIMEOUT))
            .is_err());
        assert!(PtyState::default().session(999).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn output_credits_bound_a_slow_renderer_and_preserve_all_bytes_in_order() {
        let (session, _queued, _slave, _io, events) = fixture();
        session.attach().unwrap();
        let producer = session.clone();
        let (done, finished) = mpsc::channel();
        let worker = thread::spawn(move || {
            for index in 0..1024usize {
                assert!(producer.publish(&vec![(index % 256) as u8; 8192]));
            }
            done.send(()).unwrap();
        });
        // Deliberately stop consuming. Only 256 KiB can enter the webview.
        let deadline = Instant::now() + Duration::from_secs(2);
        while session.output.lock().unwrap().outstanding_bytes < MAX_OUTSTANDING_OUTPUT
            && Instant::now() < deadline
        {
            thread::sleep(Duration::from_millis(1));
        }
        assert_eq!(
            session.output.lock().unwrap().outstanding_bytes,
            MAX_OUTSTANDING_OUTPUT
        );
        assert!(finished.try_recv().is_err());
        for index in 0..1024usize {
            let PtyEvent::Data(packet) = events.recv_timeout(Duration::from_secs(2)).unwrap()
            else {
                panic!("unexpected status");
            };
            assert_eq!(packet.sequence, index as u64 + 1);
            assert_eq!(packet.bytes, vec![(index % 256) as u8; 8192]);
            session.acknowledge(packet.sequence).unwrap();
            assert!(session.output.lock().unwrap().outstanding_bytes <= MAX_OUTSTANDING_OUTPUT);
        }
        worker.join().unwrap();
        assert_eq!(session.output.lock().unwrap().outstanding_bytes, 0);
    }

    #[cfg(unix)]
    #[test]
    fn startup_drain_uses_credits_without_blocking_attach_or_losing_early_exit_output() {
        let (session, _queued, _slave, _io, events) = fixture();
        for index in 0..128usize {
            assert!(session.publish(&vec![index as u8; 8192]));
        }
        session.set_status(PtyStatus {
            state: SessionPhase::Exited,
            message: None,
        });
        assert_eq!(session.attach().unwrap().state, SessionPhase::Exited);
        assert_eq!(
            session.output.lock().unwrap().outstanding_bytes,
            MAX_OUTSTANDING_OUTPUT
        );
        for index in 0..128usize {
            let PtyEvent::Data(packet) = events.recv_timeout(Duration::from_secs(1)).unwrap()
            else {
                panic!("expected startup bytes");
            };
            assert_eq!(packet.bytes, vec![index as u8; 8192]);
            session.acknowledge(packet.sequence).unwrap();
        }
        assert_eq!(session.output.lock().unwrap().bytes, 0);
        assert_eq!(session.output.lock().unwrap().outstanding_bytes, 0);
    }

    #[cfg(unix)]
    #[test]
    fn output_acknowledgements_are_cumulative_idempotent_and_reject_future_sequences() {
        let (session, _queued, _slave, _io, _events) = fixture();
        session.attach().unwrap();
        for _ in 0..3 {
            assert!(session.publish(b"1234"));
        }
        assert!(session.acknowledge(4).is_err());
        assert_eq!(session.output.lock().unwrap().outstanding_bytes, 12);
        session.acknowledge(2).unwrap();
        assert_eq!(session.output.lock().unwrap().outstanding_bytes, 4);
        session.acknowledge(2).unwrap();
        session.acknowledge(1).unwrap();
        assert_eq!(session.output.lock().unwrap().outstanding_bytes, 4);
        session.acknowledge(3).unwrap();
        assert_eq!(session.output.lock().unwrap().outstanding_bytes, 0);
    }

    #[cfg(unix)]
    #[test]
    fn closing_a_stalled_output_reader_unblocks_it_and_other_sessions_stay_usable() {
        let (session, _queued, _slave, _io, _events) = fixture();
        let (other, _queued2, _slave2, _io2, _events2) = fixture();
        session.attach().unwrap();
        other.attach().unwrap();
        for _ in 0..MAX_OUTSTANDING_OUTPUT / 8192 {
            assert!(session.publish(&[0; 8192]));
        }
        let producer = session.clone();
        let worker = thread::spawn(move || producer.publish(b"blocked"));
        assert!(other.publish(b"unrelated prompt"));
        assert_eq!(other.status(), PtyStatus::running());
        session.close().unwrap();
        assert!(!worker.join().unwrap());
    }

    #[cfg(unix)]
    #[test]
    fn a_lost_output_receiver_reports_disconnect_without_unbounded_retry() {
        let (session, _queued, _slave, _io, events) = fixture();
        session.attach().unwrap();
        drop(events);
        assert!(!session.publish(b"still bounded"));
        assert_eq!(session.status().state, SessionPhase::Disconnected);
        assert_eq!(session.output.lock().unwrap().bytes, b"still bounded".len());
        assert_eq!(session.output.lock().unwrap().outstanding_bytes, 0);
        session.close().unwrap();
    }
}
