import { Version } from '@microsoft/sp-core-library';
import { SPHttpClient } from '@microsoft/sp-http';
import { SPPermission } from '@microsoft/sp-page-context';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';

import { Gateway } from '../../component/gateway';
import { KanrikunApp } from '../../component/ui';

/** SharePoint のページと専用画面をつなぐ。接続先は表示中のサイトだけ。 */
export default class KanrikunWebPart extends BaseClientSideWebPart<Record<string, never>> {
  private _app: KanrikunApp | undefined;

  public render(): void {
    // ページの編集中などに再度呼ばれても、表示中の画面を作り直さない。
    if (this._app) return;
    const { spHttpClient, pageContext: { web } } = this.context;
    const version = SPHttpClient.configurations.v1;
    const gateway: Gateway = new Gateway(web.absoluteUrl, {
      get: (url, headers) => spHttpClient.get(url, version, { headers }),
      post: (url, headers, body) => spHttpClient.post(url, version, { headers, body })
    });
    this._app = new KanrikunApp(this.domElement, gateway, {
      siteTitle: web.title,
      siteUrl: web.absoluteUrl,
      canManageLists: web.permissions.hasPermission(SPPermission.manageLists)
    });
    this._app.start();
  }

  protected onDispose(): void {
    this._app?.dispose();
    this._app = undefined;
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }
}
