import { describe, expect, it } from "vitest";
import { userProfileSchema } from "../lib/user-profile";

describe("personal profile contact", () => {
  it("keeps a personal name and normalizes a Brazilian contact phone", () => {
    expect(
      userProfileSchema.parse({ display_name: " Aline ", phone: "+55 (11) 99999-9999" }),
    ).toEqual({ display_name: "Aline", phone: "+5511999999999" });
  });
  it("allows removing the optional phone", () => {
    expect(userProfileSchema.parse({ display_name: "Aline", phone: "" }).phone).toBeNull();
  });
  it("rejects a missing name and incomplete phone", () => {
    expect(userProfileSchema.safeParse({ display_name: " ", phone: "" }).success).toBe(false);
    expect(userProfileSchema.safeParse({ display_name: "Aline", phone: "123" }).success).toBe(
      false,
    );
  });
});
