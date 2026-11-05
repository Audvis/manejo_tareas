"use client";

import type { ComponentProps, ReactNode } from "react";
import type {
  Control,
  FieldPath,
  FieldValues,
  Path,
  UseFormReturn,
} from "react-hook-form";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { FieldError } from "@/lib/domain/result";
import { encodeFieldError } from "./resolver";
import { TranslatedFormMessage } from "./TranslatedFormMessage";

/** Copies server-side fieldErrors from an ActionResult onto the form. */
export function applyFieldErrors<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, "setError">,
  fieldErrors: Record<string, FieldError[]> | undefined,
): boolean {
  let applied = false;
  for (const [path, list] of Object.entries(fieldErrors ?? {})) {
    const first = list[0];
    if (!first || path === "_form") continue;
    form.setError(path as Path<T>, {
      type: first.key,
      message: encodeFieldError(first),
    });
    applied = true;
  }
  return applied;
}

type BaseFieldProps<T extends FieldValues> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<T, any, any>;
  name: FieldPath<T>;
  label: ReactNode;
  description?: ReactNode;
};

export function TextField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  ...input
}: BaseFieldProps<T> & Omit<ComponentProps<typeof Input>, "name">) {
  return (
    <FormField
      control={control as Control<T>}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input {...field} {...input} value={field.value ?? ""} />
          </FormControl>
          {description ? (
            <FormDescription>{description}</FormDescription>
          ) : null}
          <TranslatedFormMessage />
        </FormItem>
      )}
    />
  );
}

export function TextareaField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  ...input
}: BaseFieldProps<T> & Omit<ComponentProps<typeof Textarea>, "name">) {
  return (
    <FormField
      control={control as Control<T>}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Textarea {...field} {...input} value={field.value ?? ""} />
          </FormControl>
          {description ? (
            <FormDescription>{description}</FormDescription>
          ) : null}
          <TranslatedFormMessage />
        </FormItem>
      )}
    />
  );
}
