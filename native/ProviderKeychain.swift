import Foundation
import CryptoKit
import IOKit
import Darwin

// Silent, device-bound AES-256-GCM local vault (0700 dir, 0600 files).
// Zero macOS Keychain password prompts across rebuilds/updates while keeping all keys encrypted at rest.
private func hardwarePlatformUUID() -> String? {
    let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOPlatformExpertDevice"))
    defer { if service != 0 { IOObjectRelease(service) } }
    guard service != 0,
          let prop = IORegistryEntryCreateCFProperty(service, "IOPlatformUUID" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? String,
          !prop.isEmpty else {
        return nil
    }
    return prop
}

private func isSymlink(_ path: String) -> Bool {
    var st = stat()
    guard lstat(path, &st) == 0 else { return false }
    return (st.st_mode & S_IFMT) == S_IFLNK
}

private func vaultDirectory() -> URL? {
    let envDir = ProcessInfo.processInfo.environment["G0D_DATA_DIR"]
    let base: URL
    if let envDir, !envDir.isEmpty {
        base = URL(fileURLWithPath: envDir, isDirectory: true)
    } else {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support", isDirectory: true)
        base = appSupport.appendingPathComponent("G0DC0D3", isDirectory: true)
    }
    let dir = base.appendingPathComponent(".vault", isDirectory: true)
    if isSymlink(dir.path) { return nil }
    let fm = FileManager.default
    if !fm.fileExists(atPath: dir.path) {
        guard (try? fm.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])) != nil else { return nil }
    }
    _ = chmod(dir.path, 0o700)
    return dir
}

private func loadOrCreateVaultSalt(in dir: URL) -> Data? {
    let saltURL = dir.appendingPathComponent(".salt")
    if isSymlink(saltURL.path) { return nil }
    if let existing = try? Data(contentsOf: saltURL), existing.count == 32 {
        return existing
    }
    var bytes = [UInt8](repeating: 0, count: 32)
    guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
    // Atomic O_CREAT | O_EXCL | O_NOFOLLOW with 0600 prevents race & umask window
    let fd = open(saltURL.path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600)
    if fd >= 0 {
        let written = bytes.withUnsafeBytes { ptr in
            Darwin.write(fd, ptr.baseAddress, ptr.count)
        }
        close(fd)
        if written == 32 { return Data(bytes) }
        unlink(saltURL.path)
        return nil
    }
    if errno == EEXIST, !isSymlink(saltURL.path), let existing = try? Data(contentsOf: saltURL), existing.count == 32 {
        return existing
    }
    return nil
}

private func writeSecureAtomic(_ data: Data, to url: URL, in dir: URL) -> Bool {
    if isSymlink(url.path) { return false }
    let tmpURL = dir.appendingPathComponent(".tmp-\(UUID().uuidString)")
    let fd = open(tmpURL.path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600)
    guard fd >= 0 else { return false }
    let ok: Bool = data.withUnsafeBytes { ptr in
        guard let base = ptr.baseAddress else { return false }
        var remaining = ptr.count
        var offset = 0
        while remaining > 0 {
            let n = Darwin.write(fd, base.advanced(by: offset), remaining)
            if n < 0 {
                if errno == EINTR { continue }
                return false
            }
            if n == 0 { return false }
            offset += n
            remaining -= n
        }
        return true
    }
    if ok { _ = Darwin.fsync(fd) }
    close(fd)
    guard ok else { unlink(tmpURL.path); return false }
    if rename(tmpURL.path, url.path) != 0 {
        unlink(tmpURL.path)
        return false
    }
    return true
}

private func deriveVaultKey(account: String, in dir: URL) -> SymmetricKey? {
    guard let uuid = hardwarePlatformUUID(),
          let salt = loadOrCreateVaultSalt(in: dir) else { return nil }
    let ikm = SymmetricKey(data: Data(uuid.utf8))
    let info = Data("local.g0dc0d3.vault.v1:\(account)".utf8)
    return HKDF<SHA256>.deriveKey(inputKeyMaterial: ikm, salt: salt, info: info, outputByteCount: 32)
}

func providerKeychain(_ arguments: [String]) -> Int32 {
    guard arguments.count == 4,
          arguments[3].range(of: #"^[0-9a-f]{64}\.(venice|openrouter|anthropic|openai|xai|gemini|meta|nous)$"#, options: .regularExpression) != nil
    else { return 2 }

    let account = arguments[3]
    guard let dir = vaultDirectory() else { return 1 }
    let recordURL = dir.appendingPathComponent("\(account).enc")
    if isSymlink(recordURL.path) { return 1 }
    let fm = FileManager.default

    switch arguments[2] {
    case "read":
        guard fm.fileExists(atPath: recordURL.path) else { return 0 }
        guard let key = deriveVaultKey(account: account, in: dir),
              let combined = try? Data(contentsOf: recordURL),
              let box = try? AES.GCM.SealedBox(combined: combined),
              let plain = try? AES.GCM.open(box, using: key),
              plain.count <= 16384 else { return 1 }
        FileHandle.standardOutput.write(plain)
        return 0
    case "write":
        let data = FileHandle.standardInput.readData(ofLength: 16385)
        guard !data.isEmpty, data.count <= 16384 else { return 2 }
        guard let key = deriveVaultKey(account: account, in: dir),
              let sealed = try? AES.GCM.seal(data, using: key),
              let combined = sealed.combined else { return 1 }
        return writeSecureAtomic(combined, to: recordURL, in: dir) ? 0 : 1
    case "delete":
        if fm.fileExists(atPath: recordURL.path) {
            do { try fm.removeItem(at: recordURL) } catch { return 1 }
        }
        return 0
    default:
        return 2
    }
}
