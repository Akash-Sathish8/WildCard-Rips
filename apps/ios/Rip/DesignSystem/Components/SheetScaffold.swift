import SwiftUI

/// A short sheet with its action pinned at the bottom (Add funds, Withdraw, Verify your ID).
/// The content scrolls when it doesn't fit (large text, the keyboard up), the keyboard can be
/// swiped away, and the action rides above the keyboard instead of hiding under it.
/// Pair with `.growsWhileEditing(_:detent:)` so the sheet opens to full height while a field is
/// being edited.
struct SheetScaffold<Content: View, Footer: View>: View {
    @ViewBuilder var content: Content
    @ViewBuilder var footer: Footer

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) { content }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(alignment: .leading, spacing: 12) { footer }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.background)
        }
        .background(Theme.background)
    }
}

extension View {
    /// Medium and large detents; editing a field (number pads cover half the screen) moves the
    /// sheet to large, and the keyboard gets a Done button, since number pads have no return key.
    func growsWhileEditing(_ editing: Bool, detent: Binding<PresentationDetent>, done: @escaping () -> Void) -> some View {
        self
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done", action: done).fontWeight(.semibold)
                }
            }
            .onChange(of: editing) { _, now in
                if now { withAnimation(Motion.sheet) { detent.wrappedValue = .large } }
            }
    }
}
