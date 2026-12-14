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

  it("avoids BigInteger class name collision for root and nested types alongside >64-bit integers", () => {
    const rootCollision = generateJavaFromJson('{"huge": 99999999999999999999}', {
      rootClassName: "BigInteger",
      style: "lombok",
      annotation: "jackson",
      camelCase: true,
      useBigDecimalForDecimals: true,
    });
    expect(rootCollision).toContain("import java.math.BigInteger;");
    expect(rootCollision).toContain("public class BigIntegerDto {");
    expect(rootCollision).not.toContain("public class BigInteger {");
    expect(rootCollision).toContain("private BigInteger huge;");

    const nestedCollision = generateJavaFromJson(
      '{"huge": 99999999999999999999, "big_integer": {"x": 1}}',
      {
        rootClassName: "LedgerPayload",
        style: "lombok",
        annotation: "jackson",
        camelCase: true,
        useBigDecimalForDecimals: true,
      },
    );
    expect(nestedCollision).toContain("import java.math.BigInteger;");
    expect(nestedCollision).toContain("private BigInteger huge;");
    expect(nestedCollision).toContain("private BigIntegerDto bigInteger;");
    expect(nestedCollision).toContain("public static class BigIntegerDto {");
    expect(nestedCollision).not.toContain("public static class BigInteger {");
  });

  it("emits BigInteger for scientific-notation integers exceeding signed 64-bit range while keeping in-range ints as Long/Integer", () => {
    // Raw JSON string with literal scientific notation so tokens parse as JS numbers (not BigInt sentinels)
    const raw = `{
      "pos_huge": 1e20,
      "very_huge": 1e30,
      "neg_huge": -1e20,
      "edge_overflow": 9.223372036854776e+18,
      "ten_e19": 1e19,
      "sci_min_signed64": -9.223372036854776e+18,
      "exact_min_signed64": -9223372036854775808,
      "exact_max_signed64": 9223372036854775807,
      "safe_long": 1e15,
      "small_int": 1e5
    }`;

    const java = generateJavaFromJson(raw, {
      rootClassName: "MetricsDto",
      style: "lombok",
      annotation: "none",
      camelCase: true,
      useBigDecimalForDecimals: true,
    });

    expect(java).toContain("import java.math.BigInteger;");
    expect(java).toContain("private BigInteger posHuge;");
    expect(java).toContain("private BigInteger veryHuge;");
    expect(java).toContain("private BigInteger negHuge;");
    expect(java).toContain("private BigInteger edgeOverflow;");
    expect(java).toContain("private BigInteger tenE19;");
    expect(java).toContain("private Long sciMinSigned64;");
    expect(java).toContain("private Long exactMinSigned64;");
    expect(java).toContain("private Long exactMaxSigned64;");
    expect(java).toContain("private Long safeLong;");
    expect(java).toContain("private Integer smallInt;");
  });
});
