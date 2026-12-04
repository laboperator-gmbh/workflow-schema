import fs from 'fs';
import path from 'path';

import Ajv from 'ajv';
import yaml from 'yaml';

import validate from '@/validation';
import workflowStepTemplateSchema from '@/workflow-step-template-schema.json';
import workflowTemplateSchema from '@/workflow-template-schema.json';

describe('Schema validation', () => {
  describe('Workflow Template', () => {
    const fixturePath = path.resolve(
      __dirname,
      'fixtures',
      'workflow_templates',
    );

    it('should have all required properties', () => {
      const { errors, schema } = validate({});
      const requiredProperties = ['schema_version', 'info', 'fields'];

      expect(schema).toEqual(workflowTemplateSchema);
      expect(errors).toHaveLength(3);

      (errors || []).forEach((err, index) => {
        expect(err.schema).toEqual(requiredProperties);
        expect(err.message).toBe(
          `must have required property '${requiredProperties[index]}'`,
        );
        expect(err).toHaveProperty(
          'params.missingProperty',
          requiredProperties[index],
        );
      });
    });

    fs.readdirSync(fixturePath).forEach((filename) => {
      describe(`${filename}`, () => {
        it('should be validated against the correct schema', () => {
          const template = fs.readFileSync(
            path.resolve(fixturePath, filename),
            { encoding: 'utf8' },
          );
          const { errors, schema } = validate(
            yaml.parse(template, { version: '1.1' }),
            { schema: 'workflowTemplate' },
          );

          expect(errors).toBeNull();
          expect(schema).toEqual(workflowTemplateSchema);
        });
      });
    });

    describe('deeply nested onSuccess handlers', () => {
      // Validation time used to triple per level: depth 12 took several seconds.
      const depth = 12;
      const minimal = yaml.parse(
        fs.readFileSync(path.resolve(fixturePath, 'minimal.yml'), {
          encoding: 'utf8',
        }),
      ) as Record<string, unknown>;
      const nest = (leaf: Record<string, unknown>) => {
        let action = leaf;

        for (let level = 1; level < depth; level += 1) {
          action = {
            SendCommand: {
              command: `command${level}`,
              device: 'balance',
              onSuccess: { do: action },
            },
          };
        }

        return action;
      };
      const template = (leaf: Record<string, unknown>) => ({
        ...minimal,
        behaviors: [{ do: nest(leaf), when: 'run_start' }],
      });

      it('should validate a valid chain quickly', () => {
        const start = performance.now();
        const { errors } = validate(
          template({ webhook: { url: 'https://example.com' } }),
        );

        expect(errors).toBeNull();
        expect(performance.now() - start).toBeLessThan(1000);
      });

      it('should reject an invalid innermost action', () => {
        const { errors } = validate(
          template({ GetResources: { blocking: true } }),
        );

        expect(errors).toContainEqual(
          expect.objectContaining({
            message: "must have required property 'tag'",
          }),
        );
      });

      describe('evaluations of the actions schema', () => {
        // Counted instead of timed, so that a missing guard in any one of the
        // recursive actions fails regardless of machine speed.
        type Action = Record<string, unknown>;
        const { definitions } = workflowTemplateSchema;
        const workflowTemplate = definitions['workflow-template'];
        let evaluations = 0;
        const validateCounted = new Ajv({
          $comment: () => {
            evaluations += 1;
          },
          allErrors: true,
          allowUnionTypes: true,
          logger: false,
          ownProperties: true,
          strict: false,
        }).compile({
          ...workflowTemplateSchema,
          definitions: {
            ...definitions,
            'workflow-template': {
              ...workflowTemplate,
              actions: { ...workflowTemplate.actions, $comment: 'counted' },
            },
          },
        });
        const chains: { name: string; wrap: (action: Action) => Action }[] = [
          {
            name: 'GetResources',
            wrap: (action) => ({
              GetResources: { onSuccess: { do: action }, tag: 'workflow_runs' },
            }),
          },
          {
            name: 'SendCommand',
            wrap: (action) => ({
              SendCommand: {
                command: 'command',
                device: 'balance',
                onSuccess: { do: action },
              },
            }),
          },
          {
            name: 'webhook',
            wrap: (action) => ({
              webhook: {
                onSuccess: { do: action },
                url: 'https://example.com',
              },
            }),
          },
        ];

        chains.forEach(({ name, wrap }) => {
          it(`should be one per level of a ${name} chain`, () => {
            let action: Action = { webhook: { url: 'https://example.com' } };

            for (let level = 1; level < depth; level += 1) {
              action = wrap(action);
            }

            evaluations = 0;

            expect(
              validateCounted({
                ...minimal,
                behaviors: [{ do: action, when: 'run_start' }],
              }),
            ).toBe(true);
            expect(evaluations).toBe(depth);
          });
        });
      });
    });
  });

  describe('Workflow Step Template', () => {
    const fixturePath = path.resolve(
      __dirname,
      'fixtures',
      'workflow_step_templates',
    );

    it('should have all required properties', () => {
      const { errors, schema } = validate(
        {},
        { schema: 'workflowStepTemplate' },
      );
      const requiredProperties = ['substeps', 'schema_version', 'info'];

      expect(schema).toEqual(workflowStepTemplateSchema);
      expect(errors).toHaveLength(3);

      (errors || []).forEach((err, index) => {
        expect(err.message).toBe(
          `must have required property '${requiredProperties[index]}'`,
        );
        expect(err).toHaveProperty(
          'params.missingProperty',
          requiredProperties[index],
        );
      });
    });

    fs.readdirSync(fixturePath).forEach((filename) => {
      describe(`${filename}`, () => {
        it('should be validated against the correct schema', () => {
          const template = fs.readFileSync(
            path.resolve(fixturePath, filename),
            { encoding: 'utf8' },
          );
          const { errors, schema } = validate(
            yaml.parse(template, { version: '1.1' }),
            { schema: 'workflowStepTemplate' },
          );

          expect(errors).toBeNull();
          expect(schema).toEqual(workflowStepTemplateSchema);
        });
      });
    });
  });
});
