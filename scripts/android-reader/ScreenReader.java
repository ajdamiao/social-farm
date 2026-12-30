import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.graphics.Rect;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.PrintStream;

/**
 * Imprime a árvore da tela no formato do `uiautomator dump`, sem esperar a tela parar.
 * O comando do Android exige 1 segundo sem mudanças, o que nunca acontece com a barra de progresso de um vídeo.
 * Só lê a tela: não toca, não digita e não grava nada no aparelho.
 */
public final class ScreenReader {
    private static final int ATTEMPTS = 20;
    private static final int PAUSE_MS = 100;

    public static void main(String[] args) throws Exception {
        // A classe é interna do uiautomator, presente em todo Android, e só existe no aparelho.
        Class<?> type = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
        Object wrapper = type.getConstructor().newInstance();
        type.getMethod("connect").invoke(wrapper);
        int status = 1;
        try {
            status = print((UiAutomation) type.getMethod("getUiAutomation").invoke(wrapper));
        } finally {
            type.getMethod("disconnect").invoke(wrapper);
        }
        System.exit(status);
    }

    private static int print(UiAutomation automation) throws Exception {
        AccessibilityServiceInfo info = automation.getServiceInfo();
        info.flags |= AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS;
        automation.setServiceInfo(info);
        for (int attempt = 0; attempt < ATTEMPTS; attempt++) {
            // Logo após conectar ou trocar de tela, a janela ainda pode não estar disponível.
            Thread.sleep(PAUSE_MS);
            AccessibilityNodeInfo root = automation.getRootInActiveWindow();
            if (root == null || root.getChildCount() == 0) continue;
            StringBuilder xml = new StringBuilder("<hierarchy>");
            Rect screen = new Rect();
            root.getBoundsInScreen(screen);
            append(xml, root, screen);
            PrintStream out = new PrintStream(System.out, false, "UTF-8");
            out.print(xml.append("</hierarchy>"));
            out.flush();
            return 0;
        }
        System.err.println("Nenhuma janela disponível.");
        return 1;
    }

    private static void append(StringBuilder xml, AccessibilityNodeInfo node, Rect screen) {
        Rect bounds = new Rect();
        node.getBoundsInScreen(bounds);
        // Itens de listas passam da borda. O toque vai no centro da parte visível.
        if (!bounds.intersect(screen)) bounds.setEmpty();
        xml.append("<node");
        attribute(xml, "text", node.getText());
        attribute(xml, "class", node.getClassName());
        attribute(xml, "package", node.getPackageName());
        attribute(xml, "content-desc", node.getContentDescription());
        attribute(xml, "checked", String.valueOf(node.isChecked()));
        attribute(xml, "clickable", String.valueOf(node.isClickable()));
        attribute(xml, "enabled", String.valueOf(node.isEnabled()));
        attribute(xml, "focused", String.valueOf(node.isFocused()));
        attribute(xml, "selected", String.valueOf(node.isSelected()));
        attribute(xml, "bounds", bounds.toShortString());
        xml.append(">");
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null && child.isVisibleToUser()) append(xml, child, screen);
        }
        xml.append("</node>");
    }

    private static void attribute(StringBuilder xml, String name, CharSequence value) {
        xml.append(' ').append(name).append("=\"");
        for (int i = 0; value != null && i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '&') xml.append("&amp;");
            else if (c == '<') xml.append("&lt;");
            else if (c == '>') xml.append("&gt;");
            else if (c == '"') xml.append("&quot;");
            else xml.append(c);
        }
        xml.append('"');
    }
}
