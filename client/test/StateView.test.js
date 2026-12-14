import { describe, test, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import StateView from '../src/components/StateView.vue';

const mountState = (props) => mount(StateView, { props, slots: { default: '<p class="content">Данные</p>' } });

describe('StateView', () => {
  test('shows a loading indicator and hides the slot', () => {
    const w = mountState({ loading: true, error: 'ignored while loading' });
    expect(w.get('[role="status"]').text()).toContain('Загрузка');
    expect(w.find('.content').exists()).toBe(false);
    expect(w.find('[role="alert"]').exists()).toBe(false);
  });

  test('shows the error with a "Повторить" button that emits retry', async () => {
    const w = mountState({ error: 'Нет связи с сервером' });
    const alert = w.get('[role="alert"]');
    expect(alert.text()).toContain('Нет связи с сервером');
    const button = alert.get('button');
    expect(button.text()).toBe('Повторить');
    await button.trigger('click');
    expect(w.emitted('retry')).toHaveLength(1);
    expect(w.find('.content').exists()).toBe(false);
  });

  test('shows the default and a custom empty text', async () => {
    const w = mountState({ empty: true });
    expect(w.get('.empty').text()).toBe('Здесь пока пусто');
    await w.setProps({ emptyText: 'Новых приглашений нет' });
    expect(w.get('.empty').text()).toBe('Новых приглашений нет');
    expect(w.find('.content').exists()).toBe(false);
  });

  test('renders the slot when there is nothing special to show', () => {
    const w = mountState({});
    expect(w.get('.content').text()).toBe('Данные');
    expect(w.find('.state').exists()).toBe(false);
  });
});
