package frostclient.nametag.client;

/** Small calculator for /calc: + - * / % ^ and brackets. */
final class Calc {
    private final String s; private int p;
    private Calc(String s) { this.s = s.replace(" ", ""); }

    static double eval(String expr) {
        Calc c = new Calc(expr);
        double v = c.expr();
        if (c.p != c.s.length()) throw new IllegalArgumentException("Unexpected '" + c.s.charAt(c.p) + "'");
        return v;
    }

    private double expr() {
        double v = term();
        while (p < s.length() && (s.charAt(p) == '+' || s.charAt(p) == '-')) { char o = s.charAt(p++); double r = term(); v = o == '+' ? v + r : v - r; }
        return v;
    }
    private double term() {
        double v = factor();
        while (p < s.length() && (s.charAt(p) == '*' || s.charAt(p) == '/' || s.charAt(p) == '%')) {
            char o = s.charAt(p++); double r = factor();
            if (o == '*') v *= r; else if (r == 0) throw new IllegalArgumentException("Division by zero"); else v = o == '/' ? v / r : v % r;
        }
        return v;
    }
    private double factor() {
        if (p < s.length() && s.charAt(p) == '-') { p++; return -factor(); }
        double b = primary();
        if (p < s.length() && s.charAt(p) == '^') { p++; return Math.pow(b, factor()); }
        return b;
    }
    private double primary() {
        if (p >= s.length()) throw new IllegalArgumentException("Incomplete expression");
        if (s.charAt(p) == '(') {
            p++; double v = expr();
            if (p >= s.length() || s.charAt(p) != ')') throw new IllegalArgumentException("Missing )");
            p++; return v;
        }
        int st = p;
        while (p < s.length() && (Character.isDigit(s.charAt(p)) || s.charAt(p) == '.')) p++;
        if (st == p) throw new IllegalArgumentException("Unexpected '" + s.charAt(p) + "'");
        return Double.parseDouble(s.substring(st, p));
    }
}
