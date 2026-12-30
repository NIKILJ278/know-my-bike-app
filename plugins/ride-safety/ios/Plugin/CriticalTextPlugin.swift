import Capacitor
import Messages
import UIKit

/// Texts the emergency contacts without a tap, with Apple's Critical Messaging
/// API: iOS 18.2 or later, an app signed with the
/// `com.apple.developer.messages.critical-messaging` entitlement, and the
/// rider's approval, once for each contact. Apple refuses to send while the
/// app is on screen, so texts wait here until it goes to the background.
@objc(CriticalTextPlugin)
public class CriticalTextPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CriticalTextPlugin"
    public let jsName = "CriticalText"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestApproval", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendFromBackground", returnType: CAPPluginReturnPromise)
    ]

    private struct Pending {
        let id: String
        let message: String
        let phones: [String]
    }

    // Main thread only.
    private var pending: Pending?

    override public func load() {
        NotificationCenter.default.addObserver(
            self, selector: #selector(sendPending),
            name: UIApplication.didEnterBackgroundNotification, object: nil
        )
    }

    /// state: "ready" (everyone approved), "ask", or "unavailable".
    @objc func getStatus(_ call: CAPPluginCall) {
        let phones = call.getArray("phones", String.self) ?? []
        guard #available(iOS 18.2, *) else {
            call.resolve(["state": "unavailable", "reason": "iOS is older than 18.2"])
            return
        }
        Task {
            do {
                // With no contacts yet, a made-up one still shows whether the app may ask.
                let asked = (phones.isEmpty ? ["+910000000000"] : phones).map { MSRecipient(phoneNumber: $0) }
                let statuses = try await MSCriticalSMSMessenger().checkAuthorizationStatus(for: asked)
                let ready = !phones.isEmpty && asked.allSatisfy { statuses[$0] == .approved }
                call.resolve(["state": ready ? "ready" : "ask"])
            } catch {
                call.resolve(["state": "unavailable", "reason": "\(error)"])
            }
        }
    }

    @objc func requestApproval(_ call: CAPPluginCall) {
        let phones = call.getArray("phones", String.self) ?? []
        guard #available(iOS 18.2, *), !phones.isEmpty else {
            call.resolve()
            return
        }
        Task {
            do {
                _ = try await MSCriticalSMSMessenger().requestAuthorization(for: phones.map { MSRecipient(phoneNumber: $0) })
                call.resolve()
            } catch {
                call.reject("\(error)")
            }
        }
    }

    @objc func sendFromBackground(_ call: CAPPluginCall) {
        let text = Pending(
            id: call.getString("id") ?? "",
            message: call.getString("message") ?? "",
            phones: call.getArray("phones", String.self) ?? []
        )
        DispatchQueue.main.async {
            self.pending = text
            if UIApplication.shared.applicationState == .background { self.sendPending() }
            call.resolve()
        }
    }

    @objc private func sendPending() {
        guard #available(iOS 18.2, *), let text = pending else { return }
        pending = nil

        // iOS would otherwise freeze the app within seconds.
        var task = UIBackgroundTaskIdentifier.invalid
        task = UIApplication.shared.beginBackgroundTask(withName: "SOS") {
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        Task { @MainActor in
            let messenger = MSCriticalSMSMessenger()
            for phone in text.phones {
                do {
                    let sent = try await messenger.send(
                        MSCriticalMessage(messageText: text.message), to: MSRecipient(phoneNumber: phone)
                    )
                    if sent {
                        self.notifyListeners("sent", data: ["id": text.id, "phone": phone], retainUntilConsumed: true)
                    }
                } catch {
                    CAPLog.print("SOS text not sent by itself: \(error)")
                }
            }
            if task != .invalid {
                UIApplication.shared.endBackgroundTask(task)
                task = .invalid
            }
        }
    }
}
