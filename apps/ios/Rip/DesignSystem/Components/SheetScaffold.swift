import SwiftUI

/// A short sheet with its action pinned at the bottom (Add funds, Withdraw, Verify your ID).
/// The content scrolls when it doesn't fit (large text, the keyboard up), the keyboard can be
/// swiped away, and the action rides above the keyboard instead of hiding under it.
/// Pair with `.growsWhileEditing(_:detent:)` so the sheet opens to full height while a field is
/// being edited.
struct SheetScaffold<Content: View, Footer: View>: View {
    /// Reports the content's and the footer's heights together, for a sheet that sizes itself
    /// to fit (`fittedDetent`) instead of leaving a gap above its action.
    var onHeight: ((CGFloat) -> Void)? = nil
    @ViewBuilder var content: Content
    @ViewBuilder var footer: Footer
    @State private var contentHeight: CGFloat = 0
    @State private var footerHeight: CGFloat = 0

    init(onHeight: ((CGFloat) -> Void)? = nil, @ViewBuilder content: () -> Content, @ViewBuilder footer: () -> Footer) {
        self.onHeight = onHeight
        self.content = content()
        self.footer = footer()
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) { content }
                .padding(.horizontal, Theme.margin)
                .padding(.vertical, 20)
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { contentHeight = $0; report() }
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(alignment: .leading, spacing: 12) { footer }
                .padding(.horizontal, Theme.margin)
                .padding(.top, 8)
                .padding(.bottom, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.background)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { footerHeight = $0; report() }
        }
        .background(Theme.background)
    }

    private func report() {
        guard let onHeight, contentHeight > 0, footerHeight > 0 else { return }
        onHeight(contentHeight + footerHeight)
    }
}

extension View {
    /// A sheet as tall as its content (plus the navigation bar), growing to large while a field is
    /// edited. `height` comes from `SheetScaffold(onHeight:)`.
    func fittedDetent(_ height: CGFloat, selection: Binding<PresentationDetent>) -> some View {
        let fitted = PresentationDetent.height(height + 64)
        return self
            .presentationDetents([fitted, .large], selection: selection)
            .onChange(of: height) { _, _ in
                if selection.wrappedValue != .large { selection.wrappedValue = fitted }
            }
            .onAppear { if selection.wrappedValue != .large { selection.wrappedValue = fitted } }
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
