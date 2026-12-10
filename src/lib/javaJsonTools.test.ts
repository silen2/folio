import { describe, expect, it } from "vitest";
import {
  computeStructuredJsonDiff,
  generateJavaFromJson,
  toPascalCase,
} from "./javaJsonTools";

describe("JSON Module 6: Java entity generator & structured JSON diff", () => {
  it("generates Lombok @Data class with Fastjson2 @JSONField, Long IDs, BigDecimal, and nested static classes", () => {
    const sample = JSON.stringify({
      order_id: 1733800000123,
      total_amount: 99.95,
      is_vip: true,
      default: "fallback",
      line_items: [
        { sku_code: "SKU_1", qty: 2 },
        { sku_code: "SKU_2", qty: 1, discount: 0.5 },
      ],
    });

    const java = generateJavaFromJson(sample, {
      rootClassName: "order_payload.json",
      style: "lombok",
      annotation: "fastjson2",
      camelCase: true,
      useBigDecimalForDecimals: true,
    });

    expect(toPascalCase("order_payload.json")).toBe("OrderPayload");
    expect(java).toContain("import com.alibaba.fastjson2.annotation.JSONField;");
    expect(java).toContain("import java.math.BigDecimal;");
    expect(java).toContain("import lombok.Data;");
    expect(java).toContain("public class OrderPayload {");
    expect(java).toContain('@JSONField(name = "order_id")');
    expect(java).toContain("private Long orderId;");
    expect(java).toContain("private BigDecimal totalAmount;");
    expect(java).toContain('@JSONField(name = "default")');
    expect(java).toContain("private String defaultValue;");
    expect(java).toContain("private List<LineItem> lineItems;");
    expect(java).toContain("public static class LineItem {");
  });

  it("generates Java 17 records with Jackson @JsonProperty annotations", () => {
    const java = generateJavaFromJson(JSON.stringify({ user_name: "ada", age: 30 }), {
      rootClassName: "UserDto",
      style: "record",
      annotation: "jackson",
      camelCase: true,
      useBigDecimalForDecimals: false,
    });

    expect(java).toContain("import com.fasterxml.jackson.annotation.JsonProperty;");
    expect(java).toContain("public record UserDto(");
    expect(java).toContain('@JsonProperty("user_name") String userName,');
    expect(java).toContain("Integer age");
  });

  it("computes structured JSON diff ignoring key order while flagging added, removed, changed, and type-changed fields", () => {
    const identical = computeStructuredJsonDiff(
      { b: 2, a: { y: true, x: 1 } },
      { a: { x: 1, y: true }, b: 2 },
    );
    expect(identical.identical).toBe(true);
    expect(identical.entries).toEqual([]);

    const diff = computeStructuredJsonDiff(
      { id: 1, status: "OPEN", tags: ["a", "b"], legacy: true, count: 10 },
      { status: "PAID", id: 1, tags: ["a", "c", "d"], count: "10", extra: 99 },
    );
    expect(diff.identical).toBe(false);
    expect(diff.added).toBe(2); // $.extra, $.tags[2]
    expect(diff.removed).toBe(1); // $.legacy
    expect(diff.changed).toBe(3); // $.status, $.tags[1], $.count (type-changed)
    expect(diff.entries.find((e) => e.path === "$.count")?.kind).toBe("type-changed");
    expect(diff.entries.find((e) => e.path === "$.extra")?.kind).toBe("added");
    expect(diff.entries.find((e) => e.path === "$.legacy")?.kind).toBe("removed");
  });
});
