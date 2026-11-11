import SwiftUI

/// Shipping isn't open yet: the Ship buttons show "Soon". When it opens, flip `isOpen` and
/// start the shipment in the `then` closure of `shippingAddressPrompt`.
enum Shipping {
    static let isOpen = false
}

extension View {
    /// Asks for a street address the first time someone ships (sign-up doesn't ask for one),
    /// then carries on with the shipment. With an address on file it goes straight on.
    func shippingAddressPrompt(isPresented: Binding<Bool>, then ship: @escaping () -> Void) -> some View {
        sheet(isPresented: isPresented) {
            ShippingAddressSheet {
                isPresented.wrappedValue = false
                ship()
            } onCancel: {
                isPresented.wrappedValue = false
            }
        }
    }
}

/// Call from a Ship button: asks for the address first when none is saved.
@MainActor
func requestShipping(user: User?, askForAddress: Binding<Bool>, ship: () -> Void) {
    if user?.address == nil { askForAddress.wrappedValue = true } else { ship() }
}

private struct ShippingAddressSheet: View {
    @Environment(AppModel.self) private var app
    var onSaved: () -> Void
    var onCancel: () -> Void

    var body: some View {
        NavigationStack {
            AddressStep(title: "Where should we ship?") { user in
                app.update(user: user)
                onSaved()
            }
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: onCancel) } }
        }
    }
}
